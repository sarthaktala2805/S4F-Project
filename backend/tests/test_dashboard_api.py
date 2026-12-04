"""Integration and security isolation tests for /api/v1/dashboard/* endpoints."""

from __future__ import annotations

import json
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.user import User
from app.models.vehicle import Vehicle
from app.seeds import seed_ev_catalog

BACKEND_DIR = Path(__file__).resolve().parents[1]

SAMPLE_LINE_STRING = {
    "type": "LineString",
    "coordinates": [
        [77.5946, 12.9716],
        [76.6394, 12.2958],
    ],
}


@pytest.fixture()
def dashboard_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated, EV-seeded SQLite DB and FastAPI TestClient."""
    db_file = tmp_path / "test_dashboard_api.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_cfg, "head")

    engine = create_engine_for_url(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with TestingSessionLocal() as seed_session:
        seed_ev_catalog(seed_session)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestingSessionLocal
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def _register_user(
    client: TestClient,
    *,
    email: str,
    full_name: str,
    password: str = "VoltPath#2026",
) -> tuple[dict, dict[str, str]]:
    resp = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": password,
            "full_name": full_name,
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    return body["user"], headers


def _get_seeded_vehicle_by_category(session_factory, category: str) -> Vehicle:
    with session_factory() as db:
        vehicle = db.scalar(
            select(Vehicle)
            .where(Vehicle.category == category)
            .order_by(Vehicle.id.asc())
        )
        assert vehicle is not None, f"Expected seeded vehicle in category={category}"
        return vehicle


def test_dashboard_endpoints_require_authentication(dashboard_api_env) -> None:
    client, _ = dashboard_api_env

    unauthenticated_calls = [
        ("GET", "/api/v1/dashboard/summary", None),
        ("GET", "/api/v1/dashboard/vehicles", None),
        ("POST", "/api/v1/dashboard/vehicles", {"vehicle_id": 1}),
        ("PATCH", "/api/v1/dashboard/vehicles/1", {"nickname": "Test"}),
        ("DELETE", "/api/v1/dashboard/vehicles/1", None),
        ("GET", "/api/v1/dashboard/routes", None),
        (
            "POST",
            "/api/v1/dashboard/routes",
            {
                "name": "BLR-MYS",
                "origin_label": "Bengaluru",
                "destination_label": "Mysuru",
                "origin_lat": 12.9716,
                "origin_lon": 77.5946,
                "destination_lat": 12.2958,
                "destination_lon": 76.6394,
                "route_geojson": SAMPLE_LINE_STRING,
                "distance_km": 145.0,
                "duration_min": 180.0,
                "predicted_kwh": 22.0,
            },
        ),
        ("DELETE", "/api/v1/dashboard/routes/1", None),
        ("GET", "/api/v1/dashboard/journeys", None),
        (
            "POST",
            "/api/v1/dashboard/journeys",
            {
                "title": "Morning Run",
                "origin_label": "Bengaluru",
                "destination_label": "Mysuru",
                "distance_km": 145.0,
                "predicted_kwh": 22.0,
            },
        ),
        ("PATCH", "/api/v1/dashboard/journeys/1", {"actual_kwh": 21.0}),
        ("DELETE", "/api/v1/dashboard/journeys/1", None),
    ]

    for method, url, payload in unauthenticated_calls:
        resp = client.request(method, url, json=payload)
        assert resp.status_code == 401, f"{method} {url} -> {resp.status_code} {resp.text}"

    bad_token_resp = client.get(
        "/api/v1/dashboard/summary",
        headers={"Authorization": "Bearer not-a-valid-jwt"},
    )
    assert bad_token_resp.status_code == 401


def test_inactive_user_cannot_access_dashboard(dashboard_api_env) -> None:
    client, SessionLocal = dashboard_api_env
    user_a, headers_a = _register_user(
        client,
        email="inactive@voltpath.dev",
        full_name="Inactive User",
    )

    with SessionLocal() as db:
        row = db.get(User, user_a["id"])
        assert row is not None
        row.is_active = False
        db.commit()

    resp = client.get("/api/v1/dashboard/summary", headers=headers_a)
    assert resp.status_code == 403


def test_garage_vehicle_crud_primary_toggle_and_ownership_isolation(
    dashboard_api_env,
) -> None:
    client, SessionLocal = dashboard_api_env
    user_a, headers_a = _register_user(
        client,
        email="driver-a@voltpath.dev",
        full_name="Driver A",
    )
    _, headers_b = _register_user(
        client,
        email="driver-b@voltpath.dev",
        full_name="Driver B",
    )

    car_ev = _get_seeded_vehicle_by_category(SessionLocal, "car")
    two_wheeler_ev = _get_seeded_vehicle_by_category(SessionLocal, "two_wheeler")

    # Non-existent catalog vehicle -> 404
    missing_catalog = client.post(
        "/api/v1/dashboard/vehicles",
        headers=headers_a,
        json={"vehicle_id": 999999, "nickname": "Ghost EV"},
    )
    assert missing_catalog.status_code == 404

    # Invalid SoC bounds -> 422
    bad_soc = client.post(
        "/api/v1/dashboard/vehicles",
        headers=headers_a,
        json={"vehicle_id": car_ev.id, "current_soc_percent": 110.0},
    )
    assert bad_soc.status_code == 422

    # Add first EV as primary
    add_first = client.post(
        "/api/v1/dashboard/vehicles",
        headers=headers_a,
        json={
            "vehicle_id": car_ev.id,
            "nickname": "  Daily Highway Car  ",
            "current_soc_percent": 85.0,
            "is_primary": True,
        },
    )
    assert add_first.status_code == 201, add_first.text
    first_data = add_first.json()
    assert first_data["user_id"] == user_a["id"]
    assert first_data["nickname"] == "Daily Highway Car"
    assert first_data["current_soc_percent"] == 85.0
    assert first_data["is_primary"] is True
    assert first_data["vehicle"]["id"] == car_ev.id
    uv1_id = first_data["id"]

    # Add second EV as non-primary
    add_second = client.post(
        "/api/v1/dashboard/vehicles",
        headers=headers_a,
        json={
            "vehicle_id": two_wheeler_ev.id,
            "nickname": "City Scooter",
            "current_soc_percent": 60.0,
            "is_primary": False,
        },
    )
    assert add_second.status_code == 201, add_second.text
    second_data = add_second.json()
    assert second_data["is_primary"] is False
    uv2_id = second_data["id"]

    # Toggle is_primary=True on second EV -> first EV becomes is_primary=False atomically
    patch_second = client.patch(
        f"/api/v1/dashboard/vehicles/{uv2_id}",
        headers=headers_a,
        json={
            "is_primary": True,
            "nickname": "Primary Scooter",
            "current_soc_percent": 92.5,
        },
    )
    assert patch_second.status_code == 200, patch_second.text
    patched_second = patch_second.json()
    assert patched_second["is_primary"] is True
    assert patched_second["nickname"] == "Primary Scooter"
    assert patched_second["current_soc_percent"] == 92.5

    list_a = client.get("/api/v1/dashboard/vehicles", headers=headers_a)
    assert list_a.status_code == 200
    items_a = list_a.json()
    assert len(items_a) == 2
    by_id = {item["id"]: item for item in items_a}
    assert by_id[uv2_id]["is_primary"] is True
    assert by_id[uv1_id]["is_primary"] is False

    # Adding a third EV directly with is_primary=True clears uv2_id.is_primary
    add_third = client.post(
        "/api/v1/dashboard/vehicles",
        headers=headers_a,
        json={
            "vehicle_id": car_ev.id,
            "nickname": "Weekend EV",
            "current_soc_percent": 70.0,
            "is_primary": True,
        },
    )
    assert add_third.status_code == 201
    uv3_id = add_third.json()["id"]

    list_after_third = client.get("/api/v1/dashboard/vehicles", headers=headers_a).json()
    primaries = [item["id"] for item in list_after_third if item["is_primary"]]
    assert primaries == [uv3_id]

    # Cross-user ownership enforcement -> 403 Forbidden
    b_list = client.get("/api/v1/dashboard/vehicles", headers=headers_b)
    assert b_list.status_code == 200
    assert b_list.json() == []

    b_patch = client.patch(
        f"/api/v1/dashboard/vehicles/{uv1_id}",
        headers=headers_b,
        json={"nickname": "Hijacked"},
    )
    assert b_patch.status_code == 403

    b_delete = client.delete(
        f"/api/v1/dashboard/vehicles/{uv1_id}",
        headers=headers_b,
    )
    assert b_delete.status_code == 403

    # Missing ID -> 404 Not Found
    assert (
        client.patch(
            "/api/v1/dashboard/vehicles/999999",
            headers=headers_a,
            json={"nickname": "Missing"},
        ).status_code
        == 404
    )
    assert (
        client.delete("/api/v1/dashboard/vehicles/999999", headers=headers_a).status_code
        == 404
    )

    # Owner delete -> 204
    del_third = client.delete(f"/api/v1/dashboard/vehicles/{uv3_id}", headers=headers_a)
    assert del_third.status_code == 204
    remaining_ids = {
        item["id"]
        for item in client.get("/api/v1/dashboard/vehicles", headers=headers_a).json()
    }
    assert remaining_ids == {uv1_id, uv2_id}


def test_saved_routes_journeys_and_honest_analytics(dashboard_api_env) -> None:
    client, SessionLocal = dashboard_api_env
    user_a, headers_a = _register_user(
        client,
        email="analytics-a@voltpath.dev",
        full_name="Analytics A",
    )
    user_b, headers_b = _register_user(
        client,
        email="analytics-b@voltpath.dev",
        full_name="Analytics B",
    )

    car_ev = _get_seeded_vehicle_by_category(SessionLocal, "car")
    two_wheeler_ev = _get_seeded_vehicle_by_category(SessionLocal, "two_wheeler")

    # Add a primary vehicle for User A so summary reflects primary_vehicle
    add_uv = client.post(
        "/api/v1/dashboard/vehicles",
        headers=headers_a,
        json={
            "vehicle_id": car_ev.id,
            "nickname": "Primary Cruiser",
            "current_soc_percent": 78.0,
            "is_primary": True,
        },
    )
    assert add_uv.status_code == 201

    # Validation checks: blank name and invalid GeoJSON -> 422
    blank_route = client.post(
        "/api/v1/dashboard/routes",
        headers=headers_a,
        json={
            "name": "   ",
            "origin_label": "Bengaluru",
            "destination_label": "Mysuru",
            "origin_lat": 12.9716,
            "origin_lon": 77.5946,
            "destination_lat": 12.2958,
            "destination_lon": 76.6394,
            "route_geojson": SAMPLE_LINE_STRING,
            "distance_km": 145.0,
            "duration_min": 180.0,
            "predicted_kwh": 21.5,
        },
    )
    assert blank_route.status_code == 422

    bad_geojson_route = client.post(
        "/api/v1/dashboard/routes",
        headers=headers_a,
        json={
            "name": "Bad GeoJSON",
            "origin_label": "Bengaluru",
            "destination_label": "Mysuru",
            "origin_lat": 12.9716,
            "origin_lon": 77.5946,
            "destination_lat": 12.2958,
            "destination_lon": 76.6394,
            "route_geojson": {"type": "LineString", "coordinates": [[77.5946, 12.9716]]},
            "distance_km": 145.0,
            "duration_min": 180.0,
            "predicted_kwh": 21.5,
        },
    )
    assert bad_geojson_route.status_code == 422

    # Save valid GeoJSON route for User A
    create_route = client.post(
        "/api/v1/dashboard/routes",
        headers=headers_a,
        json={
            "vehicle_id": car_ev.id,
            "name": "Bengaluru to Mysuru Express",
            "origin_label": "Bengaluru",
            "destination_label": "Mysuru",
            "origin_lat": 12.9716,
            "origin_lon": 77.5946,
            "destination_lat": 12.2958,
            "destination_lon": 76.6394,
            "route_geojson": SAMPLE_LINE_STRING,
            "strategy": "energy_efficient",
            "provider": "osrm",
            "distance_km": 145.0,
            "duration_min": 175.0,
            "predicted_kwh": 21.75,
            "calculation_method": "physics",
            "starting_soc_percent": 90.0,
            "estimated_end_soc_percent": 52.0,
            "notes": "Morning departure",
        },
    )
    assert create_route.status_code == 201, create_route.text
    route_data = create_route.json()
    route_id = route_data["id"]
    assert route_data["user_id"] == user_a["id"]
    assert route_data["vehicle_label"] is not None
    assert route_data["route_geojson"]["type"] == "LineString"

    # Cross-user route isolation: User B cannot see, delete, or reference User A's route
    assert client.get("/api/v1/dashboard/routes", headers=headers_b).json() == []
    assert (
        client.delete(f"/api/v1/dashboard/routes/{route_id}", headers=headers_b).status_code
        == 403
    )
    assert (
        client.delete("/api/v1/dashboard/routes/999999", headers=headers_a).status_code
        == 404
    )

    cross_user_journey = client.post(
        "/api/v1/dashboard/journeys",
        headers=headers_b,
        json={
            "saved_route_id": route_id,
            "title": "Unauthorized Route Reuse",
            "origin_label": "Bengaluru",
            "destination_label": "Mysuru",
            "distance_km": 145.0,
            "predicted_kwh": 21.75,
        },
    )
    assert cross_user_journey.status_code == 403

    missing_route_journey = client.post(
        "/api/v1/dashboard/journeys",
        headers=headers_a,
        json={
            "saved_route_id": 999999,
            "title": "Missing Route",
            "origin_label": "Bengaluru",
            "destination_label": "Mysuru",
            "distance_km": 100.0,
            "predicted_kwh": 15.0,
        },
    )
    assert missing_route_journey.status_code == 404

    # Log Journey 1 (physics, actual_kwh=None)
    j1_resp = client.post(
        "/api/v1/dashboard/journeys",
        headers=headers_a,
        json={
            "vehicle_id": car_ev.id,
            "saved_route_id": route_id,
            "title": "Highway Leg 1",
            "origin_label": "Bengaluru",
            "destination_label": "Mysuru",
            "route_geojson": SAMPLE_LINE_STRING,
            "strategy": "energy_efficient",
            "distance_km": 100.0,
            "duration_min": 120.0,
            "predicted_kwh": 15.0,
            "actual_kwh": None,
            "calculation_method": "physics",
            "start_soc_percent": 90.0,
            "end_soc_percent": 60.0,
            "ambient_temp_c": 27.0,
            "road_condition": "highway",
            "traveled_at": "2026-12-01T08:00:00Z",
        },
    )
    assert j1_resp.status_code == 201, j1_resp.text
    j1_data = j1_resp.json()
    j1_id = j1_data["id"]
    assert j1_data["wh_per_km_predicted"] == 150.0
    assert j1_data["wh_per_km_actual"] is None
    assert j1_data["actual_kwh"] is None

    # Log Journey 2 (ml_empirical, actual_kwh logged)
    j2_resp = client.post(
        "/api/v1/dashboard/journeys",
        headers=headers_a,
        json={
            "vehicle_id": two_wheeler_ev.id,
            "title": "Urban Scooter Commute",
            "origin_label": "Indiranagar",
            "destination_label": "Whitefield",
            "distance_km": 50.0,
            "duration_min": 75.0,
            "predicted_kwh": 2.0,
            "actual_kwh": 2.5,
            "calculation_method": "ml_empirical",
            "traveled_at": "2026-12-02T09:30:00Z",
        },
    )
    assert j2_resp.status_code == 201, j2_resp.text
    j2_data = j2_resp.json()
    j2_id = j2_data["id"]
    assert j2_data["wh_per_km_predicted"] == 40.0
    assert j2_data["wh_per_km_actual"] == 50.0

    # Verify User A summary before logging actual_kwh on Journey 1
    summary_before = client.get("/api/v1/dashboard/summary", headers=headers_a)
    assert summary_before.status_code == 200, summary_before.text
    sb = summary_before.json()
    assert "VoltPath AI" not in json.dumps(sb)
    assert sb["user"]["id"] == user_a["id"]
    assert sb["garage_vehicle_count"] == 1
    assert sb["saved_route_count"] == 1
    assert sb["journey_count"] == 2
    assert sb["primary_vehicle"]["vehicle"]["id"] == car_ev.id

    analytics_before = sb["analytics"]
    assert analytics_before["journey_count"] == 2
    assert analytics_before["logged_actual_count"] == 1
    assert analytics_before["total_distance_km"] == 150.0
    assert analytics_before["total_predicted_kwh"] == 17.0
    assert analytics_before["total_actual_kwh"] == 2.5
    assert analytics_before["average_predicted_wh_per_km"] == 113.33
    assert analytics_before["average_actual_wh_per_km"] == 50.0
    assert analytics_before["prediction_vs_actual_delta_percent"] == 25.0
    assert len(analytics_before["method_breakdown"]) == 2
    methods_before = {
        row["calculation_method"]: row for row in analytics_before["method_breakdown"]
    }
    assert methods_before["physics"]["journey_count"] == 1
    assert methods_before["physics"]["logged_actual_count"] == 0
    assert methods_before["physics"]["total_actual_kwh"] is None
    assert methods_before["physics"]["average_predicted_wh_per_km"] == 150.0
    assert methods_before["physics"]["average_actual_wh_per_km"] is None
    assert methods_before["ml_empirical"]["journey_count"] == 1
    assert methods_before["ml_empirical"]["logged_actual_count"] == 1
    assert methods_before["ml_empirical"]["total_actual_kwh"] == 2.5
    assert methods_before["ml_empirical"]["average_actual_wh_per_km"] == 50.0
    assert [pt["journey_id"] for pt in analytics_before["recent_journeys_series"]] == [
        j1_id,
        j2_id,
    ]

    # Cross-user journey isolation
    assert (
        client.patch(
            f"/api/v1/dashboard/journeys/{j1_id}",
            headers=headers_b,
            json={"actual_kwh": 10.0},
        ).status_code
        == 403
    )
    assert (
        client.delete(f"/api/v1/dashboard/journeys/{j1_id}", headers=headers_b).status_code
        == 403
    )
    assert (
        client.patch(
            "/api/v1/dashboard/journeys/999999",
            headers=headers_a,
            json={"actual_kwh": 10.0},
        ).status_code
        == 404
    )

    # Update Journey 1 actual_kwh via PATCH
    patch_j1 = client.patch(
        f"/api/v1/dashboard/journeys/{j1_id}",
        headers=headers_a,
        json={"actual_kwh": 16.5, "notes": "Verified at fast charger"},
    )
    assert patch_j1.status_code == 200, patch_j1.text
    patched_j1 = patch_j1.json()
    assert patched_j1["actual_kwh"] == 16.5
    assert patched_j1["wh_per_km_actual"] == 165.0
    assert patched_j1["notes"] == "Verified at fast charger"

    # Summary after PATCH reflects updated totals & averages
    summary_after = client.get("/api/v1/dashboard/summary", headers=headers_a).json()
    analytics_after = summary_after["analytics"]
    assert analytics_after["logged_actual_count"] == 2
    assert analytics_after["total_actual_kwh"] == 19.0
    assert analytics_after["average_predicted_wh_per_km"] == 113.33
    assert analytics_after["average_actual_wh_per_km"] == 126.67
    assert analytics_after["prediction_vs_actual_delta_percent"] == 11.76

    # Empty User B summary succeeds cleanly with zero division-by-zero errors
    empty_b = client.get("/api/v1/dashboard/summary", headers=headers_b)
    assert empty_b.status_code == 200, empty_b.text
    b_data = empty_b.json()
    assert b_data["user"]["id"] == user_b["id"]
    assert b_data["garage_vehicle_count"] == 0
    assert b_data["saved_route_count"] == 0
    assert b_data["journey_count"] == 0
    assert b_data["primary_vehicle"] is None
    b_analytics = b_data["analytics"]
    assert b_analytics["journey_count"] == 0
    assert b_analytics["logged_actual_count"] == 0
    assert b_analytics["total_distance_km"] == 0.0
    assert b_analytics["total_predicted_kwh"] == 0.0
    assert b_analytics["total_actual_kwh"] is None
    assert b_analytics["average_predicted_wh_per_km"] is None
    assert b_analytics["average_actual_wh_per_km"] is None
    assert b_analytics["prediction_vs_actual_delta_percent"] is None
    assert b_analytics["method_breakdown"] == []
    assert b_analytics["category_breakdown"] == []
    assert b_analytics["recent_journeys_series"] == []

    # Delete Journey 2 and Saved Route as owner
    assert (
        client.delete(f"/api/v1/dashboard/journeys/{j2_id}", headers=headers_a).status_code
        == 204
    )
    assert (
        client.delete(f"/api/v1/dashboard/routes/{route_id}", headers=headers_a).status_code
        == 204
    )
    assert len(client.get("/api/v1/dashboard/journeys", headers=headers_a).json()) == 1
    assert client.get("/api/v1/dashboard/routes", headers=headers_a).json() == []
