"""Offline unit and FastAPI integration tests for decoupled routing, caching, and /api/v1/routes/plan."""

from __future__ import annotations

import json
from pathlib import Path
import time

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, get_settings
from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.vehicle import Vehicle
from app.schemas.geojson import Coordinate
from app.seeds import seed_ev_catalog
from app.services import routing_service
from app.services.routing_providers import (
    OpenRouteServiceProvider,
    OSRMProvider,
    RawRouteCandidate,
    RoutingProviderConfigError,
)
from app.services.routing_service import RouteCache, clear_route_cache

BACKEND_DIR = Path(__file__).resolve().parents[1]
_REAL_BUILD_ROUTING_PROVIDER = routing_service.build_routing_provider


@pytest.fixture(autouse=True)
def _clean_route_cache_and_settings():
    """Ensure every test starts and ends with an empty route cache and fresh settings."""
    clear_route_cache()
    get_settings.cache_clear()
    yield
    clear_route_cache()
    get_settings.cache_clear()


@pytest.fixture()
def routing_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated, seeded SQLite DB and FastAPI TestClient."""
    db_file = tmp_path / "test_routing_api.db"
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


def test_osrm_provider_three_alternatives_select_distinct_strategies_and_disclose_no_elevation(
    routing_api_env,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, TestingSessionLocal = routing_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")

    seen_requests: list[httpx.Request] = []

    def _osrm_handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(request)
        assert "VoltPath" in request.headers.get("User-Agent", "")
        assert request.url.params.get("geometries") == "geojson"
        assert request.url.params.get("alternatives") == "true"
        return httpx.Response(
            200,
            json={
                "code": "Ok",
                "routes": [
                    # Route A: shortest (100 km), slow 20 km/h urban crawl (300 min -> 5h HVAC load)
                    {
                        "distance": 100_000.0,
                        "duration": 18_000.0,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[77.2090, 28.6139], [77.5000, 28.4000], [77.8500, 28.1000]],
                        },
                    },
                    # Route B: fastest (70 min), longer 125 km highway (107.1 km/h -> high aero drag)
                    {
                        "distance": 125_000.0,
                        "duration": 4_200.0,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[77.2090, 28.6139], [77.7000, 28.5500], [77.8500, 28.1000]],
                        },
                    },
                    # Route C: moderate steady speed (104 km, 132 min -> 47.3 km/h -> lowest kWh)
                    {
                        "distance": 104_000.0,
                        "duration": 7_920.0,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[77.2090, 28.6139], [77.5200, 28.3600], [77.8500, 28.1000]],
                        },
                    },
                ],
            },
        )

    _install_mock_provider_transport(monkeypatch, httpx.MockTransport(_osrm_handler))

    response = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 28.6139, "lon": 77.2090},
            "destination": {"lat": 28.1000, "lon": 77.8500},
            "vehicle_id": nexon.id,
            "provider": "osrm",
            "ambient_temp_c": 40.0,
            "ac_hvac_enabled": True,
            "starting_soc_percent": 80.0,
        },
    )
    assert response.status_code == 200, response.text
    assert len(seen_requests) == 1

    body = response.json()
    assert body["provider"] == "osrm"
    assert body["cached"] is False
    assert body["recommended_strategy"] == "energy_efficient"
    assert "OpenStreetMap" in body["attribution"]
    assert "OSRM" in body["attribution"]
    assert "VoltPath AI" not in json.dumps(body)

    by_strategy = {route["strategy"]: route for route in body["routes"]}
    assert set(by_strategy.keys()) == {"shortest", "fastest", "energy_efficient", "balanced"}

    assert by_strategy["shortest"]["distance_km"] == pytest.approx(100.0)
    assert by_strategy["fastest"]["duration_min"] == pytest.approx(70.0)
    assert by_strategy["energy_efficient"]["distance_km"] == pytest.approx(104.0)
    assert (
        by_strategy["energy_efficient"]["predicted_kwh"]
        < by_strategy["shortest"]["predicted_kwh"]
        < by_strategy["fastest"]["predicted_kwh"]
    )
    assert by_strategy["energy_efficient"]["is_recommended"] is True
    assert by_strategy["shortest"]["is_recommended"] is False
    assert by_strategy["fastest"]["is_recommended"] is False

    for option in body["routes"]:
        assert option["geometry"]["type"] == "LineString"
        assert len(option["geometry"]["coordinates"]) == 3
        assert option["elevation_available"] is False
        assert option["elevation_profile"] is None
        assert option["elevation_gain_m"] is None
        assert option["elevation_loss_m"] is None
        assert option["elevation_disclosure"] is not None
        assert "flat" in option["elevation_disclosure"].lower()
        assert option["calculation_method"] == "physics"
        assert option["provenance_label"] == "estimated — physics_model"
        assert option["remaining_soc_percent"] is not None
        assert option["remaining_soc_percent"] < 80.0


def test_openrouteservice_3d_elevation_affects_energy_efficient_choice_and_missing_key_503(
    routing_api_env,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, TestingSessionLocal = routing_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")

    # 1) Without ORS_API_KEY, /api/v1/routes/plan with provider="openrouteservice" returns 503
    monkeypatch.delenv("ORS_API_KEY", raising=False)
    app.dependency_overrides[get_settings] = lambda: Settings(ORS_API_KEY=None)

    missing_key_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 18.5204, "lon": 73.8567},
            "destination": {"lat": 18.9220, "lon": 73.4000},
            "vehicle_id": nexon.id,
            "provider": "openrouteservice",
        },
    )
    assert missing_key_resp.status_code == 503
    assert "ORS_API_KEY" in missing_key_resp.json()["detail"]

    # 2) With ORS_API_KEY configured, verify Authorization header, 3D elevation extraction, and choice
    app.dependency_overrides[get_settings] = lambda: Settings(ORS_API_KEY="ors-test-secret-key")
    captured_headers: list[dict[str, str]] = []

    def _ors_handler(request: httpx.Request) -> httpx.Response:
        captured_headers.append(dict(request.headers))
        assert request.method == "POST"
        assert request.url.path.endswith("/v2/directions/driving-car/geojson")
        assert request.headers.get("authorization") == "ors-test-secret-key"
        assert "VoltPath" in request.headers.get("user-agent", "")
        return httpx.Response(
            200,
            json={
                "type": "FeatureCollection",
                "features": [
                    # Route 1: shorter (50 km, 45 min) climbing +900 m over a mountain pass
                    {
                        "type": "Feature",
                        "properties": {"summary": {"distance": 50_000.0, "duration": 2_700.0}},
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [
                                [73.8567, 18.5204, 550.0],
                                [73.6500, 18.7000, 1000.0],
                                [73.5000, 18.8200, 1450.0],
                                [73.4000, 18.9220, 1450.0],
                            ],
                        },
                    },
                    # Route 2: slightly longer (56 km, 52 min) flat valley (+40 m)
                    {
                        "type": "Feature",
                        "properties": {"summary": {"distance": 56_000.0, "duration": 3_120.0}},
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [
                                [73.8567, 18.5204, 550.0],
                                [73.7000, 18.6000, 570.0],
                                [73.5200, 18.7600, 590.0],
                                [73.4000, 18.9220, 590.0],
                            ],
                        },
                    },
                ],
            },
        )

    _install_mock_provider_transport(monkeypatch, httpx.MockTransport(_ors_handler))

    ors_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 18.5204, "lon": 73.8567},
            "destination": {"lat": 18.9220, "lon": 73.4000},
            "vehicle_id": nexon.id,
            "provider": "openrouteservice",
            "starting_soc_percent": 90.0,
        },
    )
    assert ors_resp.status_code == 200, ors_resp.text
    assert len(captured_headers) == 1

    data = ors_resp.json()
    assert data["provider"] == "openrouteservice"
    assert "OpenRouteService" in data["attribution"]

    by_strategy = {r["strategy"]: r for r in data["routes"]}
    assert by_strategy["shortest"]["distance_km"] == pytest.approx(50.0)
    assert by_strategy["shortest"]["elevation_gain_m"] == pytest.approx(900.0)
    assert by_strategy["fastest"]["distance_km"] == pytest.approx(50.0)

    # Lower +40 m valley route wins energy_efficient over shorter +900 m mountain climb!
    assert by_strategy["energy_efficient"]["distance_km"] == pytest.approx(56.0)
    assert by_strategy["energy_efficient"]["elevation_gain_m"] == pytest.approx(40.0)
    assert by_strategy["energy_efficient"]["elevation_loss_m"] == pytest.approx(0.0)
    assert (
        by_strategy["energy_efficient"]["predicted_kwh"]
        < by_strategy["shortest"]["predicted_kwh"]
    )
    assert by_strategy["energy_efficient"]["elevation_available"] is True
    assert by_strategy["energy_efficient"]["elevation_disclosure"] is None
    profile = by_strategy["energy_efficient"]["elevation_profile"]
    assert profile is not None and len(profile) == 4
    assert profile[0]["distance_km"] == 0.0
    assert profile[0]["elevation_m"] == pytest.approx(550.0)
    assert profile[-1]["elevation_m"] == pytest.approx(590.0)
    assert profile[-1]["distance_km"] > 0.0
    # Geometry coordinates normalized to 2D [lon, lat]
    assert all(len(pt) == 2 for pt in by_strategy["energy_efficient"]["geometry"]["coordinates"])


def test_ors_downsamples_large_elevation_profiles_while_preserving_endpoints_and_totals() -> None:
    coords_3d = [
        [77.0 + i * 0.001, 28.0 + i * 0.001, 200.0 + (i * 4.0 if i <= 150 else (300 - i) * 4.0)]
        for i in range(301)
    ]

    def _handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "properties": {"summary": {"distance": 45_000.0, "duration": 2_700.0}},
                        "geometry": {"type": "LineString", "coordinates": coords_3d},
                    }
                ],
            },
        )

    provider = OpenRouteServiceProvider(
        api_key="test-key",
        transport=httpx.MockTransport(_handler),
    )
    routes = provider.fetch_routes([Coordinate(lat=28.0, lon=77.0), Coordinate(lat=28.3, lon=77.3)])
    assert len(routes) == 1
    cand = routes[0]
    assert cand.elevation_available is True
    assert cand.elevation_gain_m == pytest.approx(600.0)
    assert cand.elevation_loss_m == pytest.approx(600.0)
    assert cand.elevation_profile is not None
    assert len(cand.elevation_profile) <= 200
    assert cand.elevation_profile[0].distance_km == 0.0
    assert cand.elevation_profile[0].elevation_m == pytest.approx(200.0)
    assert cand.elevation_profile[-1].elevation_m == pytest.approx(200.0)

    with pytest.raises(RoutingProviderConfigError):
        OpenRouteServiceProvider(api_key="   ")


def test_route_cache_reuses_upstream_geometry_across_vehicle_and_soc_changes(
    routing_api_env,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, TestingSessionLocal = routing_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    ather = _find_vehicle(TestingSessionLocal, make="Ather", model="450X")

    call_count = 0

    def _counting_osrm_handler(_request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        return httpx.Response(
            200,
            json={
                "code": "Ok",
                "routes": [
                    {
                        "distance": 42_000.0,
                        "duration": 3_000.0,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[77.5946, 12.9716], [77.7500, 12.9900]],
                        },
                    }
                ],
            },
        )

    _install_mock_provider_transport(monkeypatch, httpx.MockTransport(_counting_osrm_handler))

    first = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 12.9716, "lon": 77.5946},
            "destination": {"lat": 12.9900, "lon": 77.7500},
            "vehicle_id": nexon.id,
            "provider": "osrm",
            "starting_soc_percent": 80.0,
        },
    )
    assert first.status_code == 200, first.text
    first_body = first.json()
    assert first_body["cached"] is False
    assert call_count == 1

    # Same coordinates, different vehicle_id and starting_soc_percent -> upstream NOT called again
    second = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 12.9716, "lon": 77.5946},
            "destination": {"lat": 12.9900, "lon": 77.7500},
            "vehicle_id": ather.id,
            "provider": "osrm",
            "starting_soc_percent": 95.0,
        },
    )
    assert second.status_code == 200, second.text
    second_body = second.json()
    assert second_body["cached"] is True
    assert call_count == 1
    assert second_body["vehicle_id"] == ather.id
    assert (
        second_body["routes"][0]["predicted_kwh"]
        < first_body["routes"][0]["predicted_kwh"]
    )
    assert second_body["routes"][0]["starting_soc_percent"] == pytest.approx(95.0)


def test_route_cache_ttl_and_lru_eviction() -> None:
    cache = RouteCache(ttl_seconds=1, max_entries=2)
    sample = [
        RawRouteCandidate(
            coordinates=[[77.0, 28.0], [77.1, 28.1]],
            distance_km=12.0,
            duration_min=20.0,
            elevation_available=False,
            elevation_gain_m=None,
            elevation_loss_m=None,
            elevation_profile=None,
            elevation_disclosure="no elev",
        )
    ]
    k1 = ("osrm", ((28.0, 77.0), (28.1, 77.1)), True)
    k2 = ("osrm", ((28.0, 77.0), (28.2, 77.2)), True)
    k3 = ("osrm", ((28.0, 77.0), (28.3, 77.3)), True)

    cache.set(k1, sample)
    cache.set(k2, sample)
    assert cache.get(k1) is not None  # touches k1 so k2 becomes LRU
    cache.set(k3, sample)
    assert cache.get(k2) is None
    assert cache.get(k1) is not None
    assert cache.get(k3) is not None

    time.sleep(1.05)
    assert cache.get(k1) is None


def test_routing_error_boundary_cases_single_route_sharing_and_openapi(
    routing_api_env,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, TestingSessionLocal = routing_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")

    # OpenAPI includes /api/v1/routes/plan and omits VoltPath AI
    schema = app.openapi()
    assert "/api/v1/routes/plan" in set(schema["paths"].keys())
    assert "VoltPath AI" not in json.dumps(schema)

    # Unknown vehicle -> 404
    missing_vehicle_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 28.6139, "lon": 77.2090},
            "destination": {"lat": 28.4595, "lon": 77.0266},
            "vehicle_id": 999999,
            "provider": "osrm",
        },
    )
    assert missing_vehicle_resp.status_code == 404

    # Invalid coordinate -> 422
    invalid_coord_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 95.0, "lon": 77.2090},
            "destination": {"lat": 28.4595, "lon": 77.0266},
            "vehicle_id": nexon.id,
            "provider": "osrm",
        },
    )
    assert invalid_coord_resp.status_code == 422

    # Upstream HTTP 500 -> 502
    _install_mock_provider_transport(
        monkeypatch,
        httpx.MockTransport(lambda _req: httpx.Response(500, text="Internal Server Error")),
    )
    upstream_err_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 28.6139, "lon": 77.2090},
            "destination": {"lat": 28.4595, "lon": 77.0266},
            "vehicle_id": nexon.id,
            "provider": "osrm",
        },
    )
    assert upstream_err_resp.status_code == 502

    # OSRM code="NoRoute" -> 422
    _install_mock_provider_transport(
        monkeypatch,
        httpx.MockTransport(
            lambda _req: httpx.Response(200, json={"code": "NoRoute", "routes": []})
        ),
    )
    no_route_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 28.6139, "lon": 77.2090},
            "destination": {"lat": 28.4595, "lon": 77.0266},
            "vehicle_id": nexon.id,
            "provider": "osrm",
        },
    )
    assert no_route_resp.status_code == 422

    # Single-route OSRM response -> honest shares_geometry_with and strategy_note
    _install_mock_provider_transport(
        monkeypatch,
        httpx.MockTransport(
            lambda _req: httpx.Response(
                200,
                json={
                    "code": "Ok",
                    "routes": [
                        {
                            "distance": 35_000.0,
                            "duration": 2_400.0,
                            "geometry": {
                                "type": "LineString",
                                "coordinates": [[77.2090, 28.6139], [77.0266, 28.4595]],
                            },
                        }
                    ],
                },
            )
        ),
    )
    single_route_resp = client.post(
        "/api/v1/routes/plan",
        json={
            "origin": {"lat": 28.6139, "lon": 77.2090},
            "destination": {"lat": 28.4595, "lon": 77.0266},
            "vehicle_id": nexon.id,
            "provider": "osrm",
        },
    )
    assert single_route_resp.status_code == 200, single_route_resp.text
    routes = single_route_resp.json()["routes"]
    assert len(routes) == 4
    assert routes[0]["shares_geometry_with"] is None
    for shared_option in routes[1:]:
        assert shared_option["shares_geometry_with"] == "shortest"
        assert shared_option["strategy_note"] is not None
        assert "single drivable route" in shared_option["strategy_note"].lower()

    # Verify decoupling: OSRMProvider direct usage never imports frontend map libraries
    import inspect

    routing_src = inspect.getsource(routing_service).lower()
    assert "maplibre" not in routing_src
    assert "three.js" not in routing_src

    osrm_direct = OSRMProvider(
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(
                200,
                json={
                    "code": "Ok",
                    "routes": [
                        {
                            "distance": 10_000.0,
                            "duration": 600.0,
                            "geometry": {
                                "type": "LineString",
                                "coordinates": [[77.2, 28.6], [77.3, 28.7]],
                            },
                        }
                    ],
                },
            )
        )
    )
    direct_candidates = osrm_direct.fetch_routes(
        [Coordinate(lat=28.6, lon=77.2), Coordinate(lat=28.7, lon=77.3)]
    )
    assert len(direct_candidates) == 1
    assert direct_candidates[0].distance_km == pytest.approx(10.0)
