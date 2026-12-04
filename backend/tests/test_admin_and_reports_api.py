"""Integration tests for /api/v1/reports, /api/v1/admin/* RBAC, honesty guards, and create_admin."""

from __future__ import annotations

from datetime import datetime, timezone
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
from app.models.dashboard import SavedRoute
from app.models.ml_model import MLModel
from app.models.sdg import SDGPartner
from app.seeds import (
    seed_ev_catalog,
    seed_india_stations,
    seed_sdg_hub,
    upsert_admin_user,
)
from app.seeds.create_admin import main as create_admin_cli_main

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture()
def admin_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated, seeded SQLite DB and FastAPI TestClient."""
    db_file = tmp_path / "test_admin_reports.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_cfg, "head")

    engine = create_engine_for_url(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with TestingSessionLocal() as seed_db:
        seed_ev_catalog(seed_db)
        seed_india_stations(seed_db)
        seed_sdg_hub(seed_db)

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


def _register_and_headers(
    client: TestClient,
    *,
    email: str,
    full_name: str,
    role: str = "user",
    password: str = "VoltPath#2026",
) -> tuple[dict, dict[str, str]]:
    resp = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": password,
            "full_name": full_name,
            "role": role,
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    return body["user"], {"Authorization": f"Bearer {body['access_token']}"}


def _create_admin_and_headers(
    client: TestClient,
    session_factory,
    *,
    email: str = "platform-admin@voltpath.dev",
    full_name: str = "VoltPath Platform Admin",
    password: str = "VoltPathAdmin#2026",
) -> tuple[dict, dict[str, str]]:
    with session_factory() as db:
        upsert_admin_user(db, email=email, password=password, full_name=full_name)

    login_resp = client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )
    assert login_resp.status_code == 200, login_resp.text
    body = login_resp.json()
    return body["user"], {"Authorization": f"Bearer {body['access_token']}"}


def test_admin_rbac_blocks_unauthenticated_user_and_partner(admin_api_env) -> None:
    """Every /api/v1/admin/* endpoint returns 401 unauthenticated and 403 for user/partner."""
    client, session_factory = admin_api_env

    _, user_headers = _register_and_headers(
        client,
        email="driver-rbac@voltpath.dev",
        full_name="Driver RBAC",
        role="user",
    )
    _, partner_headers = _register_and_headers(
        client,
        email="partner-rbac@voltpath.dev",
        full_name="Partner RBAC",
        role="partner",
    )
    _create_admin_and_headers(client, session_factory)

    admin_calls = [
        ("GET", "/api/v1/admin/overview", None),
        (
            "POST",
            "/api/v1/admin/vehicles",
            {"make": "Test", "model": "EV", "category": "car"},
        ),
        (
            "PATCH",
            "/api/v1/admin/vehicles/1",
            {"variant": "Updated"},
        ),
        ("DELETE", "/api/v1/admin/vehicles/1", None),
        (
            "POST",
            "/api/v1/admin/stations",
            {
                "name": "Test Hub",
                "latitude": 12.9716,
                "longitude": 77.5946,
            },
        ),
        (
            "PATCH",
            "/api/v1/admin/stations/1",
            {"operator": "Updated Operator"},
        ),
        ("DELETE", "/api/v1/admin/stations/1", None),
        ("GET", "/api/v1/admin/users", None),
        ("PATCH", "/api/v1/admin/users/1", {"role": "partner"}),
        ("GET", "/api/v1/admin/sdg/partners", None),
        (
            "PATCH",
            "/api/v1/admin/sdg/partners/1/verify",
            {"verification_status": "verified"},
        ),
        ("GET", "/api/v1/admin/reports", None),
        (
            "PATCH",
            "/api/v1/admin/reports/1",
            {"status": "resolved"},
        ),
        ("GET", "/api/v1/admin/ml-models", None),
        (
            "PATCH",
            "/api/v1/admin/ml-models/1/activate",
            {"is_active": True},
        ),
        (
            "POST",
            "/api/v1/admin/ml-models/evaluate",
            {
                "static_path": "missing_static.xlsx",
                "dynamic_paths": ["missing_dynamic.csv"],
                "version": "ved-ev-v1",
            },
        ),
    ]

    for method, path, payload in admin_calls:
        kwargs = {"json": payload} if payload is not None else {}

        unauth_resp = client.request(method, path, **kwargs)
        assert unauth_resp.status_code == 401, f"{method} {path} -> {unauth_resp.text}"

        user_resp = client.request(method, path, headers=user_headers, **kwargs)
        assert user_resp.status_code == 403, f"{method} {path} -> {user_resp.text}"

        partner_resp = client.request(method, path, headers=partner_headers, **kwargs)
        assert partner_resp.status_code == 403, f"{method} {path} -> {partner_resp.text}"


def test_community_reports_submission_isolation_and_admin_moderation(admin_api_env) -> None:
    """Authenticated users submit/track reports on valid targets; admins moderate with audit metadata."""
    client, session_factory = admin_api_env

    # Unauthenticated requests rejected
    unauth_post = client.post(
        "/api/v1/reports",
        json={"target_type": "vehicle", "target_id": 1, "description": "Battery capacity needs update"},
    )
    assert unauth_post.status_code == 401
    assert client.get("/api/v1/reports/mine").status_code == 401

    user_a, user_a_headers = _register_and_headers(
        client,
        email="reporter-a@voltpath.dev",
        full_name="Reporter A",
        role="user",
    )
    _, user_b_headers = _register_and_headers(
        client,
        email="reporter-b@voltpath.dev",
        full_name="Reporter B",
        role="user",
    )
    admin_user, admin_headers = _create_admin_and_headers(client, session_factory)

    # Resolve valid seeded vehicle, station, and insert a saved route
    vehicles_resp = client.get("/api/v1/vehicles", params={"limit": 1})
    assert vehicles_resp.status_code == 200
    vehicle_id = vehicles_resp.json()["items"][0]["id"]

    stations_resp = client.get("/api/v1/stations", params={"limit": 1})
    assert stations_resp.status_code == 200
    station_id = stations_resp.json()["items"][0]["id"]

    with session_factory() as db:
        saved_route = SavedRoute(
            user_id=user_a["id"],
            vehicle_id=vehicle_id,
            name="Bengaluru to Mysuru Test",
            origin_label="Bengaluru",
            destination_label="Mysuru",
            origin_lat=12.9716,
            origin_lon=77.5946,
            destination_lat=12.2958,
            destination_lon=76.6394,
            route_geojson={"type": "LineString", "coordinates": [[77.5946, 12.9716], [76.6394, 12.2958]]},
            strategy="energy_efficient",
            provider="osrm",
            distance_km=145.0,
            duration_min=160.0,
            predicted_kwh=21.5,
            calculation_method="physics",
        )
        db.add(saved_route)
        db.commit()
        route_id = saved_route.id

    # Non-existent targets return 404
    for target_type in ("vehicle", "station", "route"):
        missing_resp = client.post(
            "/api/v1/reports",
            headers=user_a_headers,
            json={
                "target_type": target_type,
                "target_id": 999999,
                "description": "Missing target validation test",
            },
        )
        assert missing_resp.status_code == 404

    # User A submits vehicle, station, and route reports
    veh_report_resp = client.post(
        "/api/v1/reports",
        headers=user_a_headers,
        json={
            "target_type": "vehicle",
            "target_id": vehicle_id,
            "field_name": "claimed_range_km",
            "suggested_value": "465",
            "description": "Updated ARAI claimed range in latest MY2025 brochure.",
            "source_url": "https://example.org/oem-brochure",
        },
    )
    assert veh_report_resp.status_code == 201, veh_report_resp.text
    veh_report = veh_report_resp.json()
    assert veh_report["status"] == "open"
    assert veh_report["reporter_user_id"] == user_a["id"]
    assert veh_report["reporter_email"] == "reporter-a@voltpath.dev"
    assert veh_report["reviewed_by_user_id"] is None

    station_report_resp = client.post(
        "/api/v1/reports",
        headers=user_a_headers,
        json={
            "target_type": "station",
            "target_id": station_id,
            "field_name": "connectors",
            "suggested_value": "CCS2 60kW",
            "description": "Station upgraded DC cabinet from 30kW to 60kW.",
        },
    )
    assert station_report_resp.status_code == 201, station_report_resp.text

    route_report_resp = client.post(
        "/api/v1/reports",
        headers=user_a_headers,
        json={
            "target_type": "route",
            "target_id": route_id,
            "description": "Highway diversion adds 4 km near Ramanagara.",
        },
    )
    assert route_report_resp.status_code == 201, route_report_resp.text

    # User B submits separate report
    user_b_report_resp = client.post(
        "/api/v1/reports",
        headers=user_b_headers,
        json={
            "target_type": "station",
            "target_id": station_id,
            "description": "Connector labeling updated on site signage.",
        },
    )
    assert user_b_report_resp.status_code == 201

    # /mine returns strictly each user's reports
    mine_a = client.get("/api/v1/reports/mine", headers=user_a_headers)
    assert mine_a.status_code == 200
    mine_a_items = mine_a.json()
    assert len(mine_a_items) == 3
    assert all(item["reporter_user_id"] == user_a["id"] for item in mine_a_items)

    mine_b = client.get("/api/v1/reports/mine", headers=user_b_headers)
    assert mine_b.status_code == 200
    assert len(mine_b.json()) == 1

    # Admin filters and moderates User A's vehicle report
    admin_list_resp = client.get(
        "/api/v1/admin/reports",
        headers=admin_headers,
        params={"status": "open", "target_type": "vehicle"},
    )
    assert admin_list_resp.status_code == 200
    assert any(item["id"] == veh_report["id"] for item in admin_list_resp.json())

    review_resp = client.patch(
        f"/api/v1/admin/reports/{veh_report['id']}",
        headers=admin_headers,
        json={
            "status": "resolved",
            "admin_notes": "Verified against official OEM brochure and scheduled catalog update.",
        },
    )
    assert review_resp.status_code == 200, review_resp.text
    reviewed = review_resp.json()
    assert reviewed["status"] == "resolved"
    assert reviewed["reviewed_by_user_id"] == admin_user["id"]
    assert reviewed["reviewed_at"] is not None
    assert "Verified against official OEM brochure" in reviewed["admin_notes"]
    assert "VoltPath AI" not in json.dumps(reviewed)


def test_admin_ev_station_user_and_sdg_governance_honesty(admin_api_env) -> None:
    """Admin CRUD enforces nullability for missing EV specs, static-vs-live stations, self-lockout protection, and SDG verify."""
    client, session_factory = admin_api_env

    regular_user, _ = _register_and_headers(
        client,
        email="promote-me@voltpath.dev",
        full_name="Promote Candidate",
        role="user",
    )
    partner_user, partner_headers = _register_and_headers(
        client,
        email="sdg-org@voltpath.dev",
        full_name="Clean Grid Partner",
        role="partner",
    )
    admin_user, admin_headers = _create_admin_and_headers(client, session_factory)

    # 1. EV creation & update preserving null missing specs (zero fabricated values)
    ev_create_resp = client.post(
        "/api/v1/admin/vehicles",
        headers=admin_headers,
        json={
            "make": "VoltTest",
            "model": "CityCommuter",
            "variant": "Base",
            "model_year": 2026,
            "market_country": "India",
            "category": "car",
            "battery_capacity_kwh": 35.0,
            "usable_battery_kwh": 32.5,
            "drag_coefficient": None,
            "max_dc_kw": None,
            "supported_connectors": ["CCS2", "Type 2"],
            "provenance": [
                {
                    "field_name": "battery_capacity_kwh",
                    "provenance_status": "verified",
                    "source_url": "https://example.org/volttest-spec",
                    "source_type": "oem_spec",
                    "market_country": "India",
                    "model_year": 2026,
                },
                {
                    "field_name": "drag_coefficient",
                    "provenance_status": "unknown",
                    "notes": "OEM did not publish Cd.",
                },
            ],
        },
    )
    assert ev_create_resp.status_code == 201, ev_create_resp.text
    created_ev = ev_create_resp.json()
    assert created_ev["drag_coefficient"] is None
    assert created_ev["max_dc_kw"] is None
    assert created_ev["frontal_area_m2"] is None
    assert created_ev["provenance_summary"]["verified_count"] == 1
    assert created_ev["provenance_summary"]["unknown_count"] == 1

    # Update EV provenance & keep max_dc_kw null
    ev_patch_resp = client.patch(
        f"/api/v1/admin/vehicles/{created_ev['id']}",
        headers=admin_headers,
        json={
            "claimed_range_km": 310.0,
            "provenance": [
                {
                    "field_name": "claimed_range_km",
                    "provenance_status": "estimated",
                    "source_url": "https://example.org/volttest-range",
                    "source_type": "manufacturer_brochure",
                }
            ],
        },
    )
    assert ev_patch_resp.status_code == 200, ev_patch_resp.text
    patched_ev = ev_patch_resp.json()
    assert patched_ev["claimed_range_km"] == 310.0
    assert patched_ev["drag_coefficient"] is None
    assert patched_ev["max_dc_kw"] is None
    assert patched_ev["provenance_summary"]["estimated_count"] == 1

    assert client.delete(f"/api/v1/admin/vehicles/{created_ev['id']}", headers=admin_headers).status_code == 204
    assert client.get(f"/api/v1/vehicles/{created_ev['id']}").status_code == 404

    # 2. Charging station static-vs-live honesty enforcement
    fake_live_resp = client.post(
        "/api/v1/admin/stations",
        headers=admin_headers,
        json={
            "name": "Fake Live Plaza",
            "city": "Pune",
            "state": "Maharashtra",
            "latitude": 18.5204,
            "longitude": 73.8567,
            "is_live_verified": False,
            "availability_status": "available",
            "connectors": [{"connector_type": "CCS2", "power_kw": 60.0, "count": 2, "provenance_status": "verified"}],
        },
    )
    assert fake_live_resp.status_code == 422, fake_live_resp.text

    live_missing_ts = client.post(
        "/api/v1/admin/stations",
        headers=admin_headers,
        json={
            "name": "Missing Live Timestamp Hub",
            "city": "Pune",
            "state": "Maharashtra",
            "latitude": 18.5204,
            "longitude": 73.8567,
            "is_live_verified": True,
            "availability_status": "available",
            "last_live_check_at": None,
        },
    )
    assert live_missing_ts.status_code == 422, live_missing_ts.text

    valid_station_resp = client.post(
        "/api/v1/admin/stations",
        headers=admin_headers,
        json={
            "name": "Pune Honest Static Hub",
            "operator": "VoltGrid",
            "city": "Pune",
            "state": "Maharashtra",
            "latitude": 18.5204,
            "longitude": 73.8567,
            "access_type": "public",
            "static_provenance_status": "verified",
            "source_url": "https://example.org/pune-hub",
            "source_type": "operator_directory",
            "is_live_verified": False,
            "availability_status": "unknown",
            "connectors": [
                {"connector_type": "CCS2", "power_kw": 60.0, "count": 2, "provenance_status": "verified"},
                {"connector_type": "Type 2", "power_kw": 22.0, "count": 1, "provenance_status": "estimated"},
            ],
        },
    )
    assert valid_station_resp.status_code == 201, valid_station_resp.text
    created_station = valid_station_resp.json()
    assert created_station["is_live_verified"] is False
    assert created_station["availability_status"] == "unknown"
    assert len(created_station["connectors"]) == 2
    assert "not simulated" in created_station["live_status_disclosure"]

    # Patching station to fake occupied while is_live_verified=False -> 422
    bad_station_patch = client.patch(
        f"/api/v1/admin/stations/{created_station['id']}",
        headers=admin_headers,
        json={"availability_status": "occupied"},
    )
    assert bad_station_patch.status_code == 422

    # Valid patch updating connectors
    good_station_patch = client.patch(
        f"/api/v1/admin/stations/{created_station['id']}",
        headers=admin_headers,
        json={
            "operator": "VoltGrid India",
            "connectors": [
                {"connector_type": "CCS2", "power_kw": 120.0, "count": 2, "provenance_status": "verified"}
            ],
        },
    )
    assert good_station_patch.status_code == 200
    assert good_station_patch.json()["operator"] == "VoltGrid India"
    assert len(good_station_patch.json()["connectors"]) == 1
    assert good_station_patch.json()["connectors"][0]["power_kw"] == 120.0
    assert client.delete(f"/api/v1/admin/stations/{created_station['id']}", headers=admin_headers).status_code == 204

    # 3. User listing excludes password_hash; self-protection blocks demotion/deactivation
    users_resp = client.get("/api/v1/admin/users", headers=admin_headers)
    assert users_resp.status_code == 200, users_resp.text
    assert "password_hash" not in json.dumps(users_resp.json())
    assert users_resp.json()["total"] >= 3

    self_demote_resp = client.patch(
        f"/api/v1/admin/users/{admin_user['id']}",
        headers=admin_headers,
        json={"role": "user"},
    )
    assert self_demote_resp.status_code == 422

    self_deactivate_resp = client.patch(
        f"/api/v1/admin/users/{admin_user['id']}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert self_deactivate_resp.status_code == 422

    promote_resp = client.patch(
        f"/api/v1/admin/users/{regular_user['id']}",
        headers=admin_headers,
        json={"role": "partner", "is_active": True},
    )
    assert promote_resp.status_code == 200, promote_resp.text
    assert promote_resp.json()["role"] == "partner"

    # 4. SDG partner verification workflow
    sdg_create_resp = client.post(
        "/api/v1/sdg/partners",
        headers=partner_headers,
        json={
            "organization_name": "Deccan Clean Mobility Lab",
            "sector": "research_institute",
            "sdg_focus_area": "open_telemetry_research",
            "country": "India",
            "city": "Hyderabad",
            "description": "Open telemetry benchmarks for Indian urban EV fleets.",
        },
    )
    assert sdg_create_resp.status_code == 201, sdg_create_resp.text
    partner_profile = sdg_create_resp.json()
    assert partner_profile["verification_status"] == "pending"

    admin_sdg_list = client.get(
        "/api/v1/admin/sdg/partners",
        headers=admin_headers,
        params={"verification_status": "pending"},
    )
    assert admin_sdg_list.status_code == 200
    assert any(item["id"] == partner_profile["id"] for item in admin_sdg_list.json())

    verify_resp = client.patch(
        f"/api/v1/admin/sdg/partners/{partner_profile['id']}/verify",
        headers=admin_headers,
        json={"verification_status": "verified"},
    )
    assert verify_resp.status_code == 200, verify_resp.text
    assert verify_resp.json()["verification_status"] == "verified"

    with session_factory() as db:
        db_partner = db.get(SDGPartner, partner_profile["id"])
        assert db_partner is not None
        assert db_partner.verification_status == "verified"

    # 5. Overview summarizes seeded + newly updated records cleanly
    overview_resp = client.get("/api/v1/admin/overview", headers=admin_headers)
    assert overview_resp.status_code == 200, overview_resp.text
    overview = overview_resp.json()
    assert overview["vehicles_count"] >= 1
    assert overview["stations_count"] >= 1
    assert overview["live_verified_stations_count"] == 0
    assert overview["sdg_partners_count"] >= 1
    assert set(overview["provenance_status_counts"].keys()) == {
        "verified",
        "estimated",
        "unknown",
        "unavailable",
    }
    assert "VoltPath AI" not in json.dumps(overview)


def test_admin_ml_integrity_and_overview_guards(admin_api_env) -> None:
    """Admin ML routes block synthetic_test_fixture activation and never fabricate evaluation metrics."""
    client, session_factory = admin_api_env
    _, admin_headers = _create_admin_and_headers(client, session_factory)

    with session_factory() as db:
        synthetic_model = MLModel(
            version="ved-synthetic-fixture-v1",
            algorithm="GradientBoostingRegressor",
            training_dataset_name="Synthetic Fixture",
            training_dataset_license="Test Only",
            covered_categories=["car"],
            real_validation_metrics={
                "dataset_origin": "synthetic_test_fixture",
                "mae_kwh": 0.12,
                "r2_kwh": 0.99,
            },
            limitations_disclosure="Synthetic test fixture for pipeline verification only.",
            artifact_path=None,
            is_active=False,
            trained_at=datetime.now(timezone.utc),
        )
        authentic_model = MLModel(
            version="ved-authentic-ev-v1",
            algorithm="GradientBoostingRegressor",
            training_dataset_name="Vehicle Energy Dataset (VED) — gsoh/VED Pure EV Telemetry Subset",
            training_dataset_license="Apache-2.0",
            covered_categories=["car"],
            real_validation_metrics={
                "dataset_origin": "authentic_ved",
                "mae_kwh": 0.45,
                "rmse_kwh": 0.61,
                "r2_kwh": 0.87,
                "sample_count": 120,
            },
            limitations_disclosure="US Ann Arbor 2013 Nissan Leaf cohort only.",
            artifact_path="ml_artifacts/ved-authentic-ev-v1.joblib",
            is_active=False,
            trained_at=datetime.now(timezone.utc),
        )
        db.add_all([synthetic_model, authentic_model])
        db.commit()
        synthetic_id = synthetic_model.id
        authentic_id = authentic_model.id

    list_resp = client.get("/api/v1/admin/ml-models", headers=admin_headers)
    assert list_resp.status_code == 200, list_resp.text
    list_data = list_resp.json()
    assert list_data["total"] == 2
    assert "synthetic_test_fixture" in list_data["policy_notice"]
    assert "VoltPath AI" not in json.dumps(list_data)

    # Synthetic fixture activation strictly blocked with 422
    synthetic_activate = client.patch(
        f"/api/v1/admin/ml-models/{synthetic_id}/activate",
        headers=admin_headers,
        json={"is_active": True},
    )
    assert synthetic_activate.status_code == 422, synthetic_activate.text
    assert "synthetic_test_fixture" in synthetic_activate.json()["detail"]

    # Authentic model activation succeeds
    auth_activate = client.patch(
        f"/api/v1/admin/ml-models/{authentic_id}/activate",
        headers=admin_headers,
        json={"is_active": True},
    )
    assert auth_activate.status_code == 200, auth_activate.text
    assert auth_activate.json()["is_active"] is True

    overview_after_ml = client.get("/api/v1/admin/overview", headers=admin_headers)
    assert overview_after_ml.status_code == 200
    assert overview_after_ml.json()["active_ml_model_version"] == "ved-authentic-ev-v1"

    # Evaluate endpoint rejects synthetic/fixture paths AND missing real VED paths without fabricating rows
    fixture_eval_resp = client.post(
        "/api/v1/admin/ml-models/evaluate",
        headers=admin_headers,
        json={
            "static_path": "tests/fixtures/ved_sample_static.csv",
            "dynamic_paths": ["tests/fixtures/ved_sample_trips.csv"],
            "version": "ved-eval-attempt-1",
            "activate": True,
        },
    )
    assert fixture_eval_resp.status_code == 422, fixture_eval_resp.text

    missing_eval_resp = client.post(
        "/api/v1/admin/ml-models/evaluate",
        headers=admin_headers,
        json={
            "static_path": "data/VED_Static_Data_PHEV&EV.xlsx",
            "dynamic_paths": ["data/VED_171101_week.csv"],
            "version": "ved-eval-missing-1",
            "activate": False,
        },
    )
    assert missing_eval_resp.status_code == 422, missing_eval_resp.text
    assert "never fabricates ML validation metrics" in missing_eval_resp.json()["detail"]

    with session_factory() as db:
        versions = set(db.scalars(select(MLModel.version)).all())
        assert versions == {"ved-synthetic-fixture-v1", "ved-authentic-ev-v1"}


def test_create_admin_utility_promotion_and_cli_validation(admin_api_env, monkeypatch: pytest.MonkeyPatch) -> None:
    """create_admin refuses hardcoded/missing passwords and safely promotes existing users."""
    client, session_factory = admin_api_env

    user_row, _ = _register_and_headers(
        client,
        email="cli-promote@voltpath.dev",
        full_name="CLI Promote User",
        role="user",
    )

    with session_factory() as db:
        with pytest.raises(ValueError, match="Pass --promote"):
            upsert_admin_user(
                db,
                email=user_row["email"],
                password="StrongPassword#2026",
                full_name="CLI Promote User",
                promote_existing=False,
            )

        promoted = upsert_admin_user(
            db,
            email=user_row["email"],
            password="StrongPassword#2026",
            full_name="CLI Promote Admin",
            promote_existing=True,
        )
        assert promoted.role == "admin"
        assert promoted.is_active is True

    # CLI exits 2 when password is missing from both args and env
    monkeypatch.delenv("VOLTPATH_ADMIN_PASSWORD", raising=False)
    exit_code = create_admin_cli_main(["--email", "no-pass@voltpath.dev"])
    assert exit_code == 2
