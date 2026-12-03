---
phase: 4
plan: 01
wave: 1
depends_on: []
files_modified:
  - backend/app/core/config.py
  - backend/app/schemas/geojson.py
  - backend/app/schemas/routing.py
  - backend/app/services/routing_providers.py
  - backend/app/services/routing_service.py
  - backend/app/services/__init__.py
  - backend/app/api/v1/routes.py
  - backend/app/main.py
  - backend/tests/test_routing_service.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Backend RoutingProvider abstraction (OSRMProvider, OpenRouteServiceProvider) is 100% decoupled from MapLibre/Three.js and enforces rate-limit-friendly User-Agent headers and explicit config/upstream error handling"
    - "Route responses are cached in a thread-safe TTL/LRU RouteCache keyed on normalized provider, rounded coordinates, and alternatives flag so repeat calls reuse cached upstream geometry without duplicate HTTP calls"
    - "POST /api/v1/routes/plan compares up to 4 route strategies (shortest, fastest, energy_efficient, balanced) and returns normalized GeoJSON LineString geometry, distance_km, duration_min, elevation profile (or null + explicit disclosure when unavailable), predicted_kwh via energy_physics.py, and remaining_soc_percent via battery_estimator.py"
    - "Offline pytest unit and integration tests using httpx.MockTransport (never hitting live public OSRM/ORS servers) and app.openapi()['paths'] checks pass inside backend/.venv"
  artifacts:
    - path: "backend/app/core/config.py"
      provides: "Routing, geocoding, OpenChargeMap, HTTP User-Agent, and cache TTL/rate-limit configuration settings"
    - path: "backend/app/schemas/routing.py"
      provides: "Pydantic v2 contracts for Coordinate, GeoJsonLineString, ElevationPoint, RoutePlanRequest, RouteOption, and RoutePlanResponse"
    - path: "backend/app/services/routing_providers.py"
      provides: "RoutingProvider protocol/ABC plus OSRMProvider and OpenRouteServiceProvider implementations"
    - path: "backend/app/services/routing_service.py"
      provides: "Thread-safe RouteCache and RoutingService integrating energy_physics.py and battery_estimator.py across all 4 strategies"
    - path: "backend/app/api/v1/routes.py"
      provides: "FastAPI router exposing POST /api/v1/routes/plan"
    - path: "backend/app/main.py"
      provides: "FastAPI application mounting routes_router at /api/v1/routes"
    - path: "backend/tests/test_routing_service.py"
      provides: "Deterministic offline unit and integration tests using httpx.MockTransport"
  key_links:
    - from: "backend/app/api/v1/routes.py"
      to: "backend/app/services/routing_service.py"
      via: "POST /api/v1/routes/plan calling plan_ev_routes"
    - from: "backend/app/services/routing_service.py"
      to: "backend/app/services/routing_providers.py"
      via: "Provider dispatch to OSRMProvider or OpenRouteServiceProvider with RouteCache"
    - from: "backend/app/services/routing_service.py"
      to: "backend/app/services/energy_physics.py & battery_estimator.py"
      via: "Computing predicted_kwh, wh_per_km, remaining_soc_percent, and warnings for each route candidate"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/routes.py"
      via: "application.include_router(routes_router, prefix='/api/v1/routes', tags=['routes'])"
---

# Plan 4.01: Milestone 4A — Decoupled Routing Service, Caching & `/api/v1/routes/plan`

## Objective
Implement Milestone 4A's decoupled backend routing architecture (`RoutingProvider`, `OSRMProvider`, `OpenRouteServiceProvider`), thread-safe TTL/LRU response caching, rate-limit-friendly `User-Agent` headers, and `POST /api/v1/routes/plan` comparing up to 4 strategies (`shortest`, `fastest`, `energy_efficient`, `balanced`) with normalized GeoJSON geometry, elevation disclosure, physics energy estimates (`energy_physics.py`), and SoC telemetry (`battery_estimator.py`).

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/core/config.py
- backend/app/schemas/predict.py
- backend/app/services/energy_physics.py
- backend/app/services/battery_estimator.py
- backend/app/main.py

## Tasks

<task type="auto">
  <name>Add routing/API policy settings, Pydantic v2 routing schemas, and decoupled OSRM/OpenRouteService RoutingProviders</name>
  <files>
    backend/app/core/config.py
    backend/app/schemas/geojson.py
    backend/app/schemas/routing.py
    backend/app/services/routing_providers.py
  </files>
  <action>
    Extend application settings for external mobility APIs, define clean GeoJSON + multi-strategy route schemas, and build the decoupled `RoutingProvider` interface and provider implementations.

    Steps:
    1. Update `backend/app/core/config.py` (`Settings`):
       - Add `OSRM_BASE_URL: str = "https://router.project-osrm.org"`
       - Add `ORS_BASE_URL: str = "https://api.openrouteservice.org"`
       - Add `ORS_API_KEY: str | None = None`
       - Add `NOMINATIM_BASE_URL: str = "https://nominatim.openstreetmap.org"`
       - Add `OCM_BASE_URL: str = "https://api.openchargemap.io/v3"`
       - Add `OCM_API_KEY: str | None = None`
       - Add `HTTP_USER_AGENT: str = "VoltPath/0.1.0 (+https://voltpath.local; contact@voltpath.local)"`
       - Add `HTTP_TIMEOUT_SECONDS: float = 15.0`
       - Add `ROUTE_CACHE_TTL_SECONDS: int = 3600`
       - Add `ROUTE_CACHE_MAX_ENTRIES: int = 256`
       - Add `GEOCODE_CACHE_TTL_SECONDS: int = 86400`
       - Add `GEOCODE_MIN_INTERVAL_SECONDS: float = 1.05`
    2. Create `backend/app/schemas/geojson.py` with `Coordinate(BaseModel)` (`lat: float = Field(ge=-90.0, le=90.0)`, `lon: float = Field(ge=-180.0, le=180.0)`) and `GeoJsonLineString(BaseModel)` (`type: Literal["LineString"] = "LineString"`, `coordinates: list[list[float]] = Field(min_length=2)`), and create `backend/app/schemas/routing.py` (re-exporting `Coordinate` and `GeoJsonLineString` from `app.schemas.geojson` so `station.py` and `routing.py` never form a circular import):
       - Define `RouteStrategy = Literal["shortest", "fastest", "energy_efficient", "balanced"]` and `RoutingProviderName = Literal["osrm", "openrouteservice"]`.
       - Define `ElevationPoint(BaseModel)` with `distance_km: float = Field(ge=0.0)` and `elevation_m: float`.
       - Define `RoutePlanRequest(BaseModel)`:
         - `origin: Coordinate`
         - `destination: Coordinate`
         - `waypoints: list[Coordinate] = Field(default_factory=list, max_length=8)`
         - `vehicle_id: int = Field(gt=0)`
         - `provider: RoutingProviderName = "osrm"`
         - `strategies: list[RouteStrategy] = Field(default_factory=lambda: ["shortest", "fastest", "energy_efficient", "balanced"], min_length=1, max_length=4)` (deduplicate preserving order in validator).
         - `starting_soc_percent: float = Field(default=80.0, gt=0.0, le=100.0)`
         - `low_battery_threshold_percent: float = Field(default=20.0, ge=5.0, le=50.0)`
         - `road_condition: RoadCondition = "dry"` (reused from `app.schemas.predict`)
         - `ambient_temp_c: float = Field(default=25.0, ge=-40.0, le=60.0)`
         - `payload_kg: float = Field(default=0.0, ge=0.0, le=50000.0)`
         - `ac_hvac_enabled: bool = True`
         - `usable_battery_override_kwh: float | None = Field(default=None, gt=0.0, le=2000.0)`
         - `corridor_radius_km: float = Field(default=15.0, gt=0.0, le=50.0)`
         - `include_charging_stops: bool = True`
       - Define `RouteOption(BaseModel)`:
         - `strategy: RouteStrategy`, `is_recommended: bool`, `shares_geometry_with: RouteStrategy | None = None`, `strategy_note: str | None = None`
         - `provider: RoutingProviderName`, `geometry: GeoJsonLineString`
         - `distance_km: float`, `duration_min: float`, `average_speed_kmh: float`
         - `elevation_available: bool`, `elevation_gain_m: float | None = None`, `elevation_loss_m: float | None = None`, `elevation_profile: list[ElevationPoint] | None = None`, `elevation_disclosure: str | None = None`
         - `predicted_kwh: float`, `wh_per_km: float`, `calculation_method: Literal["physics"] = "physics"`, `provenance_label: str = "estimated — physics_model"`
         - `factor_breakdown: EnergyFactorBreakdown`
         - `starting_soc_percent: float`, `usable_battery_kwh_used: float | None`, `battery_capacity_source: BatteryCapacitySource`, `battery_consumed_percent: float | None`, `remaining_soc_percent: float | None`, `remaining_range_km: float | None`, `low_battery_warning: bool`, `insufficient_battery: bool`, `charging_stop_needed: bool = False`, `charging_stops: list[dict[str, Any]] = Field(default_factory=list)`
         - `warnings: list[str]`, `assumptions_used: list[SpecAssumption]`, `limitations_notice: str`, `attribution: str`
       - Define `RoutePlanResponse(BaseModel)`: `vehicle_id`, `vehicle_label`, `vehicle_category`, `provider: RoutingProviderName`, `cached: bool`, `routes: list[RouteOption]`, `recommended_strategy: RouteStrategy`, `attribution: str`, `api_policy_notice: str`.
    3. Create `backend/app/services/routing_providers.py`:
       - Define exception hierarchy: `RoutingError`, `RoutingProviderConfigError`, `RoutingUpstreamError`, `NoRouteFoundError`.
       - Define `RawRouteCandidate` dataclass (`coordinates: list[list[float]]`, `distance_km: float`, `duration_min: float`, `elevation_available: bool`, `elevation_gain_m: float | None`, `elevation_loss_m: float | None`, `elevation_profile: list[ElevationPoint] | None`, `elevation_disclosure: str | None`).
       - Define `RoutingProvider(ABC)` with `provider_name`, `supports_elevation`, `attribution`, and `fetch_routes(coordinates: list[Coordinate], *, request_alternatives: bool = True) -> list[RawRouteCandidate]`.
       - Implement `OSRMProvider`:
         - Accepts `base_url`, `user_agent`, `timeout_seconds`, and optional `transport: httpx.BaseTransport | None = None` / `http_client: httpx.Client | None = None` for dependency injection in tests.
         - Sends `GET {base_url}/route/v1/driving/{lon1},{lat1};{lon2},{lat2}` with `params={"overview": "full", "geometries": "geojson", "alternatives": "true" if (request_alternatives and len(coordinates) == 2) else "false", "steps": "false"}` and `headers={"User-Agent": user_agent, "Accept": "application/json"}`.
         - Parses `routes`, validates `code == "Ok"` and LineString coordinates, sets `elevation_available=False`, `elevation_profile=None`, `elevation_gain_m=None`, `elevation_loss_m=None`, and explicit `elevation_disclosure` explaining OSRM does not include elevation data so physics energy assumes flat 0 m grade.
         - Attribution: `"© OpenStreetMap contributors; routed via OSRM"`.
       - Implement `OpenRouteServiceProvider`:
         - Requires non-empty `api_key` (raises `RoutingProviderConfigError` if missing — never fabricates routes).
         - Sends `POST {base_url}/v2/directions/driving-car/geojson` with `headers={"Authorization": api_key, "User-Agent": user_agent, "Content-Type": "application/json"}` and JSON `{"coordinates": [[c.lon, c.lat] ...], "elevation": True, "instructions": False}` plus `alternative_routes` when `len(coordinates) == 2 and request_alternatives`.
         - Extracts 3D `[lon, lat, elev]` vertices into 2D `[[lon, lat], ...]` geometry, computes segment Haversine distances (`haversine_km`), downsamples `elevation_profile` cleanly if >200 vertices (preserving endpoints), and computes cumulative `elevation_gain_m` and `elevation_loss_m`.
         - Attribution: `"© OpenStreetMap contributors; routed via OpenRouteService"`.

    AVOID: Calling public OSRM/ORS endpoints inside unit tests or importing MapLibre/Three.js anywhere in backend; AVOID inventing elevation numbers when OSRM omits them (set `elevation_profile=None` + `elevation_disclosure`).
    USE: Clean `httpx.Client` / `httpx.BaseTransport` injection, explicit `User-Agent` headers, and strict GeoJSON `[lon, lat]` coordinate order.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.core.config import Settings; from app.schemas.routing import RoutePlanRequest, RoutePlanResponse; from app.services.routing_providers import OSRMProvider, OpenRouteServiceProvider; s = Settings(); assert 'VoltPath' in s.HTTP_USER_AGENT; print('ROUTING_PROVIDERS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `config.py`, `schemas/routing.py`, and `services/routing_providers.py` import cleanly inside `backend/.venv` with strict GeoJSON contracts, `User-Agent` settings, and decoupled `OSRMProvider` / `OpenRouteServiceProvider`.
  </done>
</task>

<task type="auto">
  <name>Implement RouteCache, multi-strategy RoutingService, and POST /api/v1/routes/plan endpoint in main.py</name>
  <files>
    backend/app/services/routing_service.py
    backend/app/services/__init__.py
    backend/app/api/v1/routes.py
    backend/app/main.py
  </files>
  <action>
    Implement route caching, strategy evaluation across `shortest`, `fastest`, `energy_efficient`, and `balanced` backed by `energy_physics.py` and `battery_estimator.py`, and expose `POST /api/v1/routes/plan`.

    Steps:
    1. Create `backend/app/services/routing_service.py`:
       - Implement thread-safe `RouteCache` (`OrderedDict` + `threading.Lock` + `time.monotonic()`) storing `list[RawRouteCandidate]` by normalized key `(provider, tuple((round(c.lat, 5), round(c.lon, 5)) for c in coords), request_alternatives)`. Expose `clear_route_cache()` and default module singleton `_DEFAULT_ROUTE_CACHE` plus injectable `cache` parameter for isolated testing.
       - Implement `build_routing_provider(provider_name, settings, transport=None) -> RoutingProvider` factory.
       - Implement `plan_ev_routes(db: Session, vehicle: Vehicle, payload: RoutePlanRequest, *, provider: RoutingProvider | None = None, route_cache: RouteCache | None = None, settings: Settings | None = None) -> RoutePlanResponse`:
         - Combine `[payload.origin, *payload.waypoints, payload.destination]`.
         - Check `route_cache`; on miss call `provider.fetch_routes(...)` and store result (`cached=False`), on hit reuse candidates (`cached=True`).
         - Deduplicate near-identical candidate geometries cleanly while keeping all distinct upstream alternatives.
         - Evaluate each candidate using `calculate_physics_energy` and `estimate_battery_and_range` from existing services:
           - Derive candidate `speed_kmh = max(15.0, min(115.0, (cand.distance_km / (cand.duration_min / 60.0)) if cand.duration_min > 0 else 50.0))`.
           - Pass `elevation_gain_m = cand.elevation_gain_m or 0.0`, `elevation_loss_m = cand.elevation_loss_m or 0.0`, `road_condition`, `ambient_temp_c`, `payload_kg`, `ac_hvac_enabled`, `starting_soc_percent`, `low_battery_threshold_percent`, `usable_battery_override_kwh`.
         - Select candidate per strategy:
           - `shortest`: candidate minimizing `distance_km`
           - `fastest`: candidate minimizing `duration_min`
           - `energy_efficient`: candidate minimizing `predicted_kwh` (factoring elevation climb/regen and speed)
           - `balanced`: candidate minimizing normalized composite `0.35 * (dist / min_dist) + 0.35 * (dur / min_dur) + 0.30 * (kwh / min_kwh)` (preferring an intermediate route if distinct alternatives exist and tie-break applies).
         - For each requested strategy in `payload.strategies`: track geometry sharing (`shares_geometry_with` when identical geometry to an earlier strategy + honest `strategy_note`), set `is_recommended=True` on `"energy_efficient"` (or `"balanced"` / first option if `"energy_efficient"` not requested), and set `charging_stop_needed = bool(range_res.low_battery_warning or range_res.insufficient_battery)` (actual stop lookup hook wired cleanly in Plan 04-03!).
         - Populate `api_policy_notice` clearly disclosing public router rate-limit caching and `© OpenStreetMap contributors` attribution.
    2. Update `backend/app/services/__init__.py` to export `RouteCache`, `clear_route_cache`, `plan_ev_routes`.
    3. Create `backend/app/api/v1/routes.py` with `router = APIRouter()`:
       - `POST /plan` (`response_model=RoutePlanResponse`, summary `"Plan and compare EV routes across up to 4 strategies"`):
         - Fetch `Vehicle` by `payload.vehicle_id` (404 if missing).
         - Call `plan_ev_routes(db, vehicle, payload)`.
         - Translate `RoutingProviderConfigError` -> HTTP `503` (detail explaining missing `ORS_API_KEY`), `NoRouteFoundError` -> HTTP `422`, `RoutingUpstreamError` -> HTTP `502`.
    4. Mount `routes_router` in `backend/app/main.py` at `prefix="/api/v1/routes", tags=["routes"]`.

    AVOID: Reimplementing physics equations or SoC formulas inside `routing_service.py` (always call `calculate_physics_energy` and `estimate_battery_and_range`); AVOID hitting upstream APIs again when changing `vehicle_id` or `starting_soc_percent` on identical coordinates (cache upstream geometry independently).
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); assert '/api/v1/routes/plan' in paths, paths; assert 'VoltPath AI' not in json.dumps(schema); print('ROUTES_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/api/v1/routes/plan` is registered in `app.openapi()['paths']`, reuses `energy_physics.py` and `battery_estimator.py`, and caches upstream route geometries cleanly.
  </done>
</task>

<task type="auto">
  <name>Write offline pytest suite mocking OSRM/ORS via httpx.MockTransport and run full pytest</name>
  <files>
    backend/tests/test_routing_service.py
  </files>
  <action>
    Write deterministic offline unit and FastAPI `TestClient` tests in `backend/tests/test_routing_service.py` using `httpx.MockTransport` so no live public routing servers are ever called during `pytest`.

    Steps:
    1. Set up an isolated Alembic-migrated + seeded (`seed_ev_catalog`) SQLite DB fixture and `clear_route_cache()` autouse cleanup.
    2. Test `OSRMProvider` with `httpx.MockTransport`:
       - Verify `User-Agent` header is sent.
       - Return 3 distinct route alternatives tested at `ambient_temp_c=40.0`, `ac_hvac_enabled=True`: Route A = shortest (`100 km`, `300 min` / `20.0 km/h` slow urban crawl with 5h HVAC load), Route B = fastest (`125 km`, `70 min` / `107.1 km/h` high aero drag), Route C = steady moderate speed (`104 km`, `132 min` / `47.3 km/h`), so `shortest` picks Route A, `fastest` picks Route B, and `energy_efficient` genuinely picks Route C!
       - Verify `elevation_available is False`, `elevation_profile is None`, `elevation_disclosure` explains flat terrain fallback, and `provenance_label == "estimated — physics_model"`.
    3. Test `OpenRouteServiceProvider` with `httpx.MockTransport`:
       - Verify `Authorization` key & `User-Agent` header.
       - Return 2 GeoJSON features with 3D `[lon, lat, elev]` coordinates: Route 1 shorter (`50 km`, `45 min`) climbing `+900 m` over a mountain pass; Route 2 slightly longer (`56 km`, `52 min`) flat valley (`+40 m`). Verify `elevation_available=True`, `elevation_profile` populated with `distance_km` + `elevation_m`, `elevation_gain_m` / `elevation_loss_m` accurate, `shortest`/`fastest` select Route 1, and `energy_efficient` selects Route 2 because lower climb beats shorter distance!
       - Verify missing `ORS_API_KEY` returns HTTP `503` cleanly via `/api/v1/routes/plan`.
    4. Test TTL caching & vehicle-switch reuse:
       - Call `/api/v1/routes/plan` twice with same coords (even changing `vehicle_id` or `starting_soc_percent` on call #2) -> `MockTransport` call counter stays `1`, first response `cached=False`, second response `cached=True`, and predicted `kWh` reflects the second vehicle!
    5. Test error & boundary cases:
       - Unknown `vehicle_id` -> `404`; invalid coords (`lat=95`) -> `422`; upstream HTTP 500 -> `502`; OSRM `code="NoRoute"` -> `422`; single-route OSRM response sets `shares_geometry_with` and honest `strategy_note` without inventing fake alternative routes; `app.openapi()['paths']` includes `/api/v1/routes/plan`; `"VoltPath AI"` absent.
    6. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.

    AVOID: Allowing any live network request to `router.project-osrm.org` or `api.openrouteservice.org` during `pytest`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All tests in `tests/test_routing_service.py` and existing Phase 1–3 tests pass inside `backend/.venv` with 100% mocked upstream HTTP.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `RoutingProvider` (`OSRMProvider`, `OpenRouteServiceProvider`) is backend-decoupled and sends valid `User-Agent` headers
- [ ] Thread-safe route caching prevents redundant upstream OSRM/ORS requests
- [ ] `POST /api/v1/routes/plan` compares up to 4 strategies (`shortest`, `fastest`, `energy_efficient`, `balanced`) returning normalized GeoJSON, elevation profile (or null + disclosure), physics `kWh`, and remaining SoC
- [ ] Full `pytest tests -v` passes with deterministic `httpx.MockTransport` mocks and zero regressions

## Success Criteria
- [ ] All 3 tasks verified passing using `backend/.venv/Scripts/python.exe`
- [ ] `app.openapi()['paths']` contains `/api/v1/routes/plan`
- [ ] No live external API calls occur during `pytest`
