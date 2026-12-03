"""Offline FastAPI integration tests for India charging stations and route stop recommendations."""

from __future__ import annotations

import json
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.station import ChargingConnector, ChargingStation
from app.models.vehicle import Vehicle
from app.seeds import OCM_ATTRIBUTION, seed_ev_catalog, seed_india_stations
from app.services import routing_service
from app.services.routing_service import clear_route_cache

BACKEND_DIR = Path(__file__).resolve().parents[1]
_REAL_BUILD_ROUTING_PROVIDER = routing_service.build_routing_provider

BENGALURU_CHENNAI_COORDS = [
    [77.5946, 12.9716],  # Bengaluru
    [77.6602, 12.8452],  # Electronic City
    [77.8253, 12.7409],  # Hosur
    [78.2137, 12.5186],  # Krishnagiri
    [79.1325, 12.9165],  # Vellore
    [79.9419, 12.9675],  # Sriperumbudur
    [80.2707, 13.0827],  # Chennai
]


@pytest.fixture(autouse=True)
def _reset_caches():
    """Keep route cache and settings cache clean around each test."""
    clear_route_cache()
    get_settings.cache_clear()
    yield
    clear_route_cache()
    get_settings.cache_clear()


@pytest.fixture()
def stations_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Create an isolated Alembic-migrated SQLite DB seeded with EVs and India charging stations."""
    db_file = tmp_path / "test_stations_api.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_cfg, "head")

    engine = create_engine_for_url(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with TestingSessionLocal() as session:
        seed_ev_catalog(session)
        seed_india_stations(session)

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


def _find_vehicle(session_factory, *, make: str, model: str) -> Vehicle:
    with session_factory() as db:
        vehicle = db.scalar(select(Vehicle).where(Vehicle.make == make, Vehicle.model == model))
        assert vehicle is not None, f"Expected seeded vehicle {make} {model}"
        return vehicle


def _install_mock_provider_transport(
    monkeypatch: pytest.MonkeyPatch,
    mock_transport: httpx.BaseTransport,
) -> None:
    """Inject httpx.MockTransport into build_routing_provider so no live HTTP calls occur."""

    def _wrapped_builder(provider_name, settings, transport=None):  # noqa: ANN001
        return _REAL_BUILD_ROUTING_PROVIDER(
            provider_name,
            settings,
            transport=transport or mock_transport,
        )

    monkeypatch.setattr(routing_service, "build_routing_provider", _wrapped_builder)


def test_openapi_includes_station_routes_and_preserves_voltpath_branding() -> None:
    schema = app.openapi()
    paths = set(schema["paths"].keys())
    assert {"/api/v1/stations", "/api/v1/stations/along-route"}.issubset(paths)
    assert "VoltPath AI" not in json.dumps(schema)


def test_list_stations_proximity_keyword_city_connector_and_pagination(
    stations_api_env,
) -> None:
    client, _ = stations_api_env

    # Proximity around central Bengaluru sorted by ascending distance_km
    prox_resp = client.get(
        "/api/v1/stations",
        params={"lat": 12.9716, "lon": 77.5946, "radius_km": 30.0},
    )
    assert prox_resp.status_code == 200, prox_resp.text
    prox_body = prox_resp.json()
    assert prox_body["total"] >= 3
    distances = [item["distance_km"] for item in prox_body["items"]]
    assert all(d is not None and d <= 30.0 for d in distances)
    assert distances == sorted(distances)
    assert any(item["city"] == "Bengaluru" for item in prox_body["items"])

    # Keyword + state + connector alias ("type 2 ac" -> "Type 2") + min_power_kw
    filter_resp = client.get(
        "/api/v1/stations",
        params={
            "q": "Zeon",
            "state": "Tamil Nadu",
            "connector": "type 2 ac",
            "min_power_kw": 7.0,
            "limit": 1,
            "offset": 0,
        },
    )
    assert filter_resp.status_code == 200, filter_resp.text
    filter_body = filter_resp.json()
    assert filter_body["total"] >= 1
    assert len(filter_body["items"]) == 1
    assert filter_body["items"][0]["state"] == "Tamil Nadu"
    assert "Zeon" in (filter_body["items"][0]["operator"] or "")


def test_list_stations_bbox_and_validation_errors(stations_api_env) -> None:
    client, _ = stations_api_env

    # Bounding box covering Mumbai / Navi Mumbai / Khalapur corridor
    bbox_resp = client.get(
        "/api/v1/stations",
        params={"bbox": "72.7,18.8,73.9,19.3"},
    )
    assert bbox_resp.status_code == 200, bbox_resp.text
    bbox_items = bbox_resp.json()["items"]
    cities = {item["city"] for item in bbox_items}
    assert {"Mumbai", "Navi Mumbai", "Khalapur"} <= cities
    assert "Lonavala" not in cities
    assert "Pune" not in cities
    for item in bbox_items:
        assert 72.7 <= item["longitude"] <= 73.9
        assert 18.8 <= item["latitude"] <= 19.3

    # Malformed bbox -> 422
    for bad_bbox in ("73.9,18.8,72.7,19.3", "bad,bbox", "72.7,18.8,73.9", "72.7,18.8,73.9,95.0"):
        bad_resp = client.get("/api/v1/stations", params={"bbox": bad_bbox})
        assert bad_resp.status_code == 422, f"Expected 422 for bbox={bad_bbox!r}"

    # Unpaired lat/lon -> 422
    assert client.get("/api/v1/stations", params={"lat": 12.9716}).status_code == 422
    assert client.get("/api/v1/stations", params={"lon": 77.5946}).status_code == 422

    # Unknown vehicle_id -> 404
    assert client.get("/api/v1/stations", params={"vehicle_id": 999999}).status_code == 404


def test_list_stations_ev_connector_compatibility_across_categories(
    stations_api_env,
) -> None:
    client, TestingSessionLocal = stations_api_env

    # Insert an AC-only Type 2 station to test ac_compatible vs max_ac_kw=None exclusion
    with TestingSessionLocal() as db:
        ac_only_station = ChargingStation(
            name="Test AC-Only Type 2 Hub",
            operator="BESCOM",
            city="Bengaluru",
            state="Karnataka",
            country="India",
            latitude=12.9500,
            longitude=77.6000,
            address="Test AC Plaza, Bengaluru",
            access_type="public",
            static_provenance_status="verified",
            source_url="https://bescom.karnataka.gov.in/",
            source_type="gov_portal",
            availability_status="unknown",
            is_live_verified=False,
            last_live_check_at=None,
        )
        db.add(ac_only_station)
        db.flush()
        db.add(
            ChargingConnector(
                station_id=ac_only_station.id,
                connector_type="Type 2",
                power_kw=7.4,
                count=2,
                provenance_status="verified",
            )
        )
        db.commit()

    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    ather = _find_vehicle(TestingSessionLocal, make="Ather", model="450X")
    iqube = _find_vehicle(TestingSessionLocal, make="TVS", model="iQube")
    ultra_bus = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Ultra Electric")

    # 1) Nexon.ev (CCS2, max_ac_kw=7.2) matches CCS2 (exact) and AC-only Type 2 (ac_compatible)
    nexon_resp = client.get(
        "/api/v1/stations",
        params={"vehicle_id": nexon.id, "limit": 200},
    )
    assert nexon_resp.status_code == 200
    nexon_items = nexon_resp.json()["items"]
    assert nexon_items
    by_name = {item["name"]: item for item in nexon_items}
    assert "Test AC-Only Type 2 Hub" in by_name
    assert by_name["Test AC-Only Type 2 Hub"]["compatibility_match"] == "ac_compatible"
    assert by_name["Test AC-Only Type 2 Hub"]["compatible_connectors"] == ["Type 2"]
    assert by_name["Electronic City Phase 1 BESCOM Charging Hub"]["compatibility_match"] == "exact"
    assert "CCS2" in by_name["Electronic City Phase 1 BESCOM Charging Hub"]["compatible_connectors"]

    # 2) Ather 450X (LECCS) matches only LECCS stations
    ather_resp = client.get(
        "/api/v1/stations",
        params={"vehicle_id": ather.id, "limit": 200},
    )
    assert ather_resp.status_code == 200
    ather_items = ather_resp.json()["items"]
    assert ather_items
    for item in ather_items:
        assert item["compatibility_match"] == "exact"
        assert item["compatible_connectors"] == ["LECCS"]
        assert "Test AC-Only Type 2 Hub" != item["name"]

    # 3) TVS iQube (15A-AC-Socket) matches only 15A-AC-Socket stations
    iqube_resp = client.get(
        "/api/v1/stations",
        params={"vehicle_id": iqube.id, "limit": 200},
    )
    assert iqube_resp.status_code == 200
    iqube_items = iqube_resp.json()["items"]
    assert iqube_items
    for item in iqube_items:
        assert item["compatibility_match"] == "exact"
        assert item["compatible_connectors"] == ["15A-AC-Socket"]

    # 4) Tata Ultra Electric bus (CCS2, max_ac_kw=None) must NOT match AC-only Type 2 stations
    bus_resp = client.get(
        "/api/v1/stations",
        params={"vehicle_id": ultra_bus.id, "limit": 200},
    )
    assert bus_resp.status_code == 200
    bus_items = bus_resp.json()["items"]
    assert bus_items
    bus_names = {item["name"] for item in bus_items}
    assert "Test AC-Only Type 2 Hub" not in bus_names
    for item in bus_items:
        assert item["compatibility_match"] == "exact"
        assert item["compatible_connectors"] == ["CCS2"]


def test_static_vs_live_separation_and_ocm_attribution(stations_api_env) -> None:
    client, TestingSessionLocal = stations_api_env

    # Every seeded station must strictly separate static metadata from unverified live status
    resp = client.get("/api/v1/stations", params={"limit": 200})
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] >= 25
    assert body["live_data_policy_notice"]
    assert OCM_ATTRIBUTION not in body["attributions"]

    for item in body["items"]:
        assert item["is_live_verified"] is False
        assert item["availability_status"] in {"unknown", "unavailable"}
        assert item["last_live_check_at"] is None
        assert item["live_status_disclosure"]

    # Insert one synthetic OCM-sourced test row and confirm CC BY 4.0 attribution is emitted
    with TestingSessionLocal() as db:
        ocm_station = ChargingStation(
            name="Synthetic OCM MG Road Hub",
            operator="BESCOM OCM",
            city="Bengaluru",
            state="Karnataka",
            country="India",
            latitude=12.9756,
            longitude=77.6066,
            address="MG Road, Bengaluru",
            access_type="public",
            static_provenance_status="estimated",
            source_url="https://openchargemap.org/site/poi/details/999001",
            source_type="open_charge_map",
            availability_status="unknown",
            is_live_verified=False,
            last_live_check_at=None,
        )
        db.add(ocm_station)
        db.flush()
        db.add(
            ChargingConnector(
                station_id=ocm_station.id,
                connector_type="CCS2",
                power_kw=50.0,
                count=2,
                provenance_status="estimated",
            )
        )
        db.commit()

    after_ocm_resp = client.get("/api/v1/stations", params={"limit": 200})
    assert after_ocm_resp.status_code == 200
    after_ocm_body = after_ocm_resp.json()
    assert "Open Charge Map (CC BY 4.0)" in after_ocm_body["attributions"]
    ocm_item = next(
        item for item in after_ocm_body["items"] if item["name"] == "Synthetic OCM MG Road Hub"
    )
    assert ocm_item["is_live_verified"] is False
    assert ocm_item["availability_status"] == "unknown"
    assert ocm_item["live_status_disclosure"]


def test_along_route_stations_and_charging_stop_recommendations(stations_api_env) -> None:
    client, TestingSessionLocal = stations_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    kangoo = _find_vehicle(TestingSessionLocal, make="Renault", model="Kangoo E-Tech Electric")
    tesla = _find_vehicle(TestingSessionLocal, make="Tesla", model="Model 3")

    # 1) Low starting SoC on Bengaluru -> Chennai recommends compatible CCS2 stops in route order
    low_soc_resp = client.post(
        "/api/v1/stations/along-route",
        json={
            "geometry": {"type": "LineString", "coordinates": BENGALURU_CHENNAI_COORDS},
            "corridor_radius_km": 15.0,
            "vehicle_id": nexon.id,
            "starting_soc_percent": 35.0,
            "low_battery_threshold_percent": 20.0,
            "predicted_kwh": 52.0,
            "usable_battery_kwh": 37.26,
        },
    )
    assert low_soc_resp.status_code == 200, low_soc_resp.text
    low_body = low_soc_resp.json()

    corridor_cities = [s["city"] for s in low_body["corridor_stations"]]
    for expected_city in ("Hosur", "Krishnagiri", "Vellore", "Sriperumbudur"):
        assert expected_city in corridor_cities

    progress_values = [s["route_progress_km"] for s in low_body["corridor_stations"]]
    assert progress_values == sorted(progress_values)

    assert low_body["charging_stop_needed"] is True
    recs = low_body["charging_stop_recommendations"]
    assert len(recs) >= 2
    rec_progress = [r["route_progress_km"] for r in recs]
    assert rec_progress == sorted(rec_progress)
    for rec in recs:
        assert rec["station"]["is_live_verified"] is False
        assert rec["station"]["availability_status"] in {"unknown", "unavailable"}
        assert rec["station"]["live_status_disclosure"]
        assert "CCS2" in rec["station"]["compatible_connectors"]
        assert rec["recommended_charge_to_soc_percent"] == pytest.approx(80.0)
        # Nexon.ev has max_dc_kw=null in ev_seed.json -> honest None + disclosure
        assert rec["estimated_charge_time_min"] is None
        assert rec["charge_time_disclosure"]

    # 2) Vehicle with known max_dc_kw (Renault Kangoo 80 kW) computes estimated_charge_time_min
    kangoo_resp = client.post(
        "/api/v1/stations/along-route",
        json={
            "geometry": {"type": "LineString", "coordinates": BENGALURU_CHENNAI_COORDS},
            "corridor_radius_km": 15.0,
            "vehicle_id": kangoo.id,
            "starting_soc_percent": 35.0,
            "low_battery_threshold_percent": 20.0,
            "predicted_kwh": 65.0,
            "usable_battery_kwh": 45.0,
        },
    )
    assert kangoo_resp.status_code == 200, kangoo_resp.text
    kangoo_recs = kangoo_resp.json()["charging_stop_recommendations"]
    assert kangoo_recs
    assert all(
        r["estimated_charge_time_min"] is not None and r["estimated_charge_time_min"] > 0
        for r in kangoo_recs
    )

    # 3) Short 30 km Bengaluru hop at 95% SoC requires zero charging stops
    short_hop_resp = client.post(
        "/api/v1/stations/along-route",
        json={
            "geometry": {
                "type": "LineString",
                "coordinates": [[77.5946, 12.9716], [77.7367, 12.9852]],
            },
            "corridor_radius_km": 10.0,
            "vehicle_id": nexon.id,
            "starting_soc_percent": 95.0,
            "low_battery_threshold_percent": 20.0,
            "predicted_kwh": 4.5,
            "usable_battery_kwh": 37.26,
        },
    )
    assert short_hop_resp.status_code == 200, short_hop_resp.text
    short_body = short_hop_resp.json()
    assert short_body["charging_stop_needed"] is False
    assert short_body["charging_stop_recommendations"] == []

    # 4) Range gap with zero compatible stations (Tesla NACS in India) emits warning
    nacs_resp = client.post(
        "/api/v1/stations/along-route",
        json={
            "geometry": {"type": "LineString", "coordinates": BENGALURU_CHENNAI_COORDS},
            "corridor_radius_km": 15.0,
            "vehicle_id": tesla.id,
            "starting_soc_percent": 35.0,
            "low_battery_threshold_percent": 20.0,
            "predicted_kwh": 52.0,
            "usable_battery_kwh": 75.0,
        },
    )
    assert nacs_resp.status_code == 200, nacs_resp.text
    nacs_body = nacs_resp.json()
    assert nacs_body["total_corridor_stations"] == 0
    assert nacs_body["charging_stop_needed"] is True
    assert nacs_body["charging_stop_recommendations"] == []
    assert nacs_body["corridor_warnings"]

    # 5) Unknown vehicle_id -> 404
    missing_resp = client.post(
        "/api/v1/stations/along-route",
        json={
            "geometry": {"type": "LineString", "coordinates": BENGALURU_CHENNAI_COORDS},
            "vehicle_id": 999999,
        },
    )
    assert missing_resp.status_code == 404


def test_routes_plan_integrates_charging_stops_graceful_null_battery_and_ocm_attribution(
    stations_api_env,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, TestingSessionLocal = stations_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    ultra_bus = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Ultra Electric")

    def _osrm_corridor_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "code": "Ok",
                "routes": [
                    {
                        "distance": 340_000.0,
                        "duration": 19_200.0,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": BENGALURU_CHENNAI_COORDS,
                        },
                    }
                ],
            },
        )

    _install_mock_provider_transport(monkeypatch, httpx.MockTransport(_osrm_corridor_handler))

    # 1) Low SoC route plan populates charging_stops on each RouteOption
    plan_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 12.9716, "lon": 77.5946},
            "destination": {"lat": 13.0827, "lon": 80.2707},
            "vehicle_id": nexon.id,
            "provider": "osrm",
            "starting_soc_percent": 35.0,
            "low_battery_threshold_percent": 20.0,
            "corridor_radius_km": 15.0,
            "include_charging_stops": True,
        },
    )
    assert plan_resp.status_code == 200, plan_resp.text
    plan_body = plan_resp.json()
    assert "VoltPath AI" not in json.dumps(plan_body)
    assert OCM_ATTRIBUTION not in plan_body["attribution"]

    for option in plan_body["routes"]:
        assert option["charging_stop_needed"] is True
        assert option["corridor_station_count"] >= 4
        assert len(option["charging_stops"]) >= 2
        stop_progress = [stop["route_progress_km"] for stop in option["charging_stops"]]
        assert stop_progress == sorted(stop_progress)
        for stop in option["charging_stops"]:
            assert stop["station"]["is_live_verified"] is False
            assert stop["station"]["availability_status"] in {"unknown", "unavailable"}
            assert stop["station"]["live_status_disclosure"]

    # 2) include_charging_stops=False omits charging_stops while keeping battery flags
    no_stops_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 12.9716, "lon": 77.5946},
            "destination": {"lat": 13.0827, "lon": 80.2707},
            "vehicle_id": nexon.id,
            "provider": "osrm",
            "starting_soc_percent": 35.0,
            "include_charging_stops": False,
        },
    )
    assert no_stops_resp.status_code == 200, no_stops_resp.text
    for option in no_stops_resp.json()["routes"]:
        assert option["charging_stop_needed"] is True
        assert option["charging_stops"] == []
        assert option["corridor_station_count"] == 0

    # 3) Vehicle with unknown/null battery capacity degrades gracefully without inventing range
    bus_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 12.9716, "lon": 77.5946},
            "destination": {"lat": 13.0827, "lon": 80.2707},
            "vehicle_id": ultra_bus.id,
            "provider": "osrm",
            "starting_soc_percent": 50.0,
            "include_charging_stops": True,
        },
    )
    assert bus_resp.status_code == 200, bus_resp.text
    for option in bus_resp.json()["routes"]:
        assert option["usable_battery_kwh_used"] is None
        assert option["charging_stop_needed"] is False
        assert option["charging_stops"] == []
        assert option["corridor_station_count"] >= 4
        assert option["charging_warnings"]

    # 4) Corridor containing an OCM station appends CC BY 4.0 attribution into RoutePlanResponse
    with TestingSessionLocal() as db:
        ocm_corridor_station = ChargingStation(
            name="OCM Hosur Corridor Stop",
            operator="OCM Contributor",
            city="Hosur",
            state="Tamil Nadu",
            country="India",
            latitude=12.7420,
            longitude=77.8260,
            address="NH-44, Hosur",
            access_type="public",
            static_provenance_status="estimated",
            source_url="https://openchargemap.org/site/poi/details/999002",
            source_type="open_charge_map",
            availability_status="unknown",
            is_live_verified=False,
            last_live_check_at=None,
        )
        db.add(ocm_corridor_station)
        db.flush()
        db.add(
            ChargingConnector(
                station_id=ocm_corridor_station.id,
                connector_type="CCS2",
                power_kw=60.0,
                count=2,
                provenance_status="estimated",
            )
        )
        db.commit()

    ocm_plan_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 12.9716, "lon": 77.5946},
            "destination": {"lat": 13.0827, "lon": 80.2707},
            "vehicle_id": nexon.id,
            "provider": "osrm",
            "starting_soc_percent": 35.0,
            "include_charging_stops": True,
        },
    )
    assert ocm_plan_resp.status_code == 200, ocm_plan_resp.text
    ocm_plan_body = ocm_plan_resp.json()
    assert OCM_ATTRIBUTION in ocm_plan_body["attribution"]
    assert all(OCM_ATTRIBUTION in r["attribution"] for r in ocm_plan_body["routes"])
