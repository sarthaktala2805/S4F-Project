---
phase: 4
plan: 03
wave: 3
depends_on: ["01", "02"]
files_modified:
  - backend/app/schemas/station.py
  - backend/app/schemas/routing.py
  - backend/app/services/station_finder.py
  - backend/app/services/routing_service.py
  - backend/app/services/__init__.py
  - backend/app/api/v1/stations.py
  - backend/app/main.py
  - backend/tests/test_stations_api.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "GET /api/v1/stations supports keyword search, city/state filtering, proximity radius (lat/lon/radius_km), bounding box (bbox), connector filtering, and EV compatibility filtering (vehicle_id), returning strictly separated static metadata vs live availability (is_live_verified=false, explicit live_status_disclosure)"
    - "POST /api/v1/stations/along-route finds stations within corridor_radius_km of a route GeoJSON LineString ordered by route_progress_km and recommends compatible charging stops whenever projected SoC drops below the safety buffer"
    - "POST /api/v1/routes/plan populates charging_stops and charging_stop_needed on each RouteOption via the station finder recommender when include_charging_stops=true"
    - "Offline pytest integration tests verify proximity, bbox, EV connector compatibility across categories, honest unknown/unavailable live status, along-route charging stop recommendations, and app.openapi()['paths']"
  artifacts:
    - path: "backend/app/schemas/station.py"
      provides: "Pydantic v2 contracts for station responses, connectors, proximity/corridor queries, and charging stop recommendations"
    - path: "backend/app/services/station_finder.py"
      provides: "Portable Haversine & point-to-polyline spatial queries, EV connector compatibility matcher, and charging-stop recommender"
    - path: "backend/app/api/v1/stations.py"
      provides: "FastAPI router exposing GET /api/v1/stations and POST /api/v1/stations/along-route"
    - path: "backend/app/services/routing_service.py"
      provides: "Integration of recommend_route_charging_stops into plan_ev_routes"
    - path: "backend/app/main.py"
      provides: "FastAPI app mounting stations_router at /api/v1/stations"
    - path: "backend/tests/test_stations_api.py"
      provides: "Integration tests for spatial/bbox/connector station queries, corridor matching, and SoC-triggered charging stop recommendations"
  key_links:
    - from: "backend/app/api/v1/stations.py"
      to: "backend/app/services/station_finder.py"
      via: "GET /stations and POST /stations/along-route querying ChargingStation + ChargingConnector"
    - from: "backend/app/services/routing_service.py"
      to: "backend/app/services/station_finder.py"
      via: "plan_ev_routes enriching RouteOption.charging_stops when include_charging_stops=True"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/stations.py"
      via: "application.include_router(stations_router, prefix='/api/v1/stations', tags=['stations'])"
---

# Plan 4.03: Milestone 4B (Part 2) — India Station Finder API & Route Charging-Stop Recommender

## Objective
Build the portable spatial Charging Station Finder service and API (`GET /api/v1/stations` and `POST /api/v1/stations/along-route`), enforce connector compatibility matching across EV categories, recommend charging stops when projected SoC drops below the safety threshold (both standalone and integrated into `POST /api/v1/routes/plan`), and prove all behavior with offline `pytest` tests.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/models/station.py
- backend/app/models/vehicle.py
- backend/app/schemas/routing.py
- backend/app/services/routing_service.py
- backend/data/india_stations_seed.json
- backend/data/ev_seed.json

## Tasks

<task type="auto">
  <name>Create station schemas, spatial/corridor station_finder service, and /api/v1/stations API endpoints</name>
  <files>
    backend/app/schemas/station.py
    backend/app/services/station_finder.py
    backend/app/services/__init__.py
    backend/app/api/v1/stations.py
    backend/app/main.py
  </files>
  <action>
    Implement portable SQLite/PostgreSQL spatial search, connector compatibility matching, corridor charging stop recommendations, and mount `/api/v1/stations` in `main.py`.

    Steps:
    1. Create `backend/app/schemas/station.py`:
       - `ChargingConnectorResponse` (`ConfigDict(from_attributes=True)`): `id`, `connector_type`, `power_kw`, `count`, `provenance_status`.
       - `ChargingStationResponse`:
         - Static fields: `id`, `name`, `operator`, `city`, `state`, `country`, `latitude`, `longitude`, `address`, `access_type`, `static_provenance_status`, `source_url`, `source_type`, `last_verified_at`, `connectors: list[ChargingConnectorResponse]`.
         - Live availability fields (strictly separated): `availability_status`, `is_live_verified`, `last_live_check_at`, `live_status_disclosure: str`.
         - Optional spatial/compatibility context: `distance_km: float | None = None`, `route_progress_km: float | None = None`, `compatibility_match: Literal["exact", "ac_compatible"] | None = None`, `compatible_connectors: list[str] = Field(default_factory=list)`.
       - `StationListResponse`: `items`, `total`, `limit`, `offset`, `live_data_policy_notice`, `attributions: list[str]`.
       - `AlongRouteStationsRequest`: import `GeoJsonLineString` from `app.schemas.geojson` (avoiding circular imports with `app.schemas.routing`), `corridor_radius_km: float = Field(default=15.0, gt=0.0, le=50.0)`, `vehicle_id: int | None = Field(default=None, gt=0)`, `starting_soc_percent: float = Field(default=80.0, gt=0.0, le=100.0)`, `low_battery_threshold_percent: float = Field(default=20.0, ge=5.0, le=50.0)`, `predicted_kwh: float | None = Field(default=None, gt=0.0)`, `usable_battery_kwh: float | None = Field(default=None, gt=0.0)`.
       - `ChargingStopRecommendation`: `station: ChargingStationResponse`, `route_progress_km: float`, `detour_km: float`, `projected_arrival_soc_percent: float`, `recommended_charge_to_soc_percent: float`, `estimated_charge_time_min: float | None`, `charge_time_disclosure: str | None = None`, `recommendation_reason: str`.
       - `AlongRouteStationsResponse`: `corridor_stations: list[ChargingStationResponse]`, `total_corridor_stations: int`, `charging_stop_needed: bool`, `charging_stop_recommendations: list[ChargingStopRecommendation]`, `corridor_warnings: list[str]`, `live_data_policy_notice: str`, `attributions: list[str]`.
    2. Create `backend/app/services/station_finder.py`:
       - Portable pure-Python geometry helpers:
         - `haversine_km(lat1, lon1, lat2, lon2) -> float`
         - `polyline_cumulative_distances_km(coords: list[list[float]]) -> list[float]`
         - `point_to_polyline_distance_km(lat, lon, coords: list[list[float]]) -> tuple[float, float]` returning `(min_distance_km, route_progress_km)` via local equirectangular projection onto each `[lon, lat]` segment.
       - Connector normalization & EV compatibility helper `evaluate_station_compatibility(station, vehicle)`:
         - Normalize aliases (`"type 2"` / `"type 2 ac"` -> `"type 2"`, `"ccs2"` / `"ccs type 2"` -> `"ccs2"`, etc.).
         - Match exact vehicle `supported_connectors` (`compatibility_match="exact"`), and if vehicle has `CCS2` and `max_ac_kw` is not `None`, also allow `"Type 2"` (`compatibility_match="ac_compatible"`, preferring DC `CCS2` over AC `Type 2` when ranking stops!).
       - `search_stations(db: Session, ...)` supporting `q`, `city`, `state`, `lat`/`lon`/`radius_km`, `bbox`, `connector`, `vehicle_id`, `access_type`, `min_power_kw`, `limit`, `offset`. Include `"Open Charge Map (CC BY 4.0)"` in `attributions` whenever any returned or stored record has `source_type == "open_charge_map"` (and always preserve `live_status_disclosure` when `is_live_verified is False`).
       - `find_stations_and_stops_along_route(db: Session, payload: AlongRouteStationsRequest) -> AlongRouteStationsResponse`:
         - Filter stations within `corridor_radius_km` (using bounding-box prefilter + exact `point_to_polyline_distance_km`), apply EV compatibility filter if `vehicle_id` provided, sort by `route_progress_km`.
         - When `predicted_kwh` and `usable_battery_kwh` are supplied and projected end SoC (`starting_soc - (predicted_kwh / usable_battery_kwh) * 100`) is `<= low_battery_threshold_percent` (matching `battery_estimator.py`):
           - Walk route distance budget safely before hitting `low_battery_threshold_percent`, greedily select reachable compatible corridor stations (preferring highest compatible kW / exact DC match with lowest detour), reset virtual SoC to `80%` after each stop (repeating for multi-stop highways if needed), compute `estimated_charge_time_min` using `min(station_max_compatible_kw, vehicle_max_dc_or_ac_kw)` (or `None` + disclosure if kW missing), and emit clear warning if a range gap has zero compatible corridor stations!
    3. Create `backend/app/api/v1/stations.py` exposing `GET ""` and `POST "/along-route"` (validating paired `lat`/`lon` -> 422 if half-specified, valid `bbox` -> 422 on malformed bounds, `vehicle_id` -> 404 if not found).
    4. Export `station_finder` functions in `backend/app/services/__init__.py` and mount `stations_router` in `backend/app/main.py` at `/api/v1/stations`.

    AVOID: Using PostGIS-only or SpatiaLite-only SQL functions that break SQLite or PostgreSQL portability; AVOID fabricating `availability_status="available"` or estimating live occupancy in charging stop recommendations.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); assert {'/api/v1/stations', '/api/v1/stations/along-route'}.issubset(paths), paths; print('STATIONS_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/api/v1/stations` and `/api/v1/stations/along-route` appear in `app.openapi()['paths']` and implement portable spatial, compatibility, and static-vs-live logic.
  </done>
</task>

<task type="auto">
  <name>Wire route charging-stop recommender cleanly into POST /api/v1/routes/plan</name>
  <files>
    backend/app/schemas/routing.py
    backend/app/services/routing_service.py
  </files>
  <action>
    Connect `station_finder.find_stations_and_stops_along_route` into `RoutingService.plan_ev_routes` so route planning directly returns compatible India charging stop recommendations when projected SoC drops below the safety buffer.

    Steps:
    1. Update `backend/app/schemas/routing.py`:
       - Type `RouteOption.charging_stops` cleanly as `list[ChargingStopRecommendation]` (importing `ChargingStopRecommendation` from `app.schemas.station`), plus `corridor_station_count: int = 0` and `charging_warnings: list[str] = Field(default_factory=list)`.
    2. Update `backend/app/services/routing_service.py`:
       - When `payload.include_charging_stops` is `True`:
         - For each `RouteOption`, call `find_stations_and_stops_along_route` with the option's `geometry`, `corridor_radius_km=payload.corridor_radius_km`, `vehicle_id=vehicle.id`, `starting_soc_percent=payload.starting_soc_percent`, `low_battery_threshold_percent=payload.low_battery_threshold_percent`, `predicted_kwh=opt.predicted_kwh`, and `usable_battery_kwh=opt.usable_battery_kwh_used`.
         - Populate `charging_stop_needed`, `charging_stops`, `corridor_station_count`, `charging_warnings`, and append OCM CC BY 4.0 attribution into `RoutePlanResponse.attribution` if any recommended/corridor station came from OCM.
       - Ensure `plan_ev_routes` still degrades gracefully if `usable_battery_kwh_used is None` (returns corridor count/warnings without inventing battery range).

    AVOID: Re-querying upstream OSRM/ORS APIs during charging-stop lookup; AVOID altering physics kWh calculations based on stop suggestions (keep route physics independent).
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.schemas.routing import RouteOption; from app.services.routing_service import plan_ev_routes; assert 'charging_stops' in RouteOption.model_fields; print('ROUTE_STOP_WIRING_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `RouteOption` and `plan_ev_routes` natively populate typed `charging_stops`, `charging_stop_needed`, and corridor warnings.
  </done>
</task>

<task type="auto">
  <name>Write offline pytest integration suite for /api/v1/stations, corridor stops, and /api/v1/routes/plan stop integration</name>
  <files>
    backend/tests/test_stations_api.py
  </files>
  <action>
    Write comprehensive API integration tests in `backend/tests/test_stations_api.py` covering spatial queries, connector compatibility, strict live-status honesty, and low-SoC route stop recommendations.

    Steps:
    1. Build an isolated Alembic-migrated SQLite DB fixture seeded with BOTH `seed_ev_catalog` and `seed_india_stations`.
    2. Test `GET /api/v1/stations`:
       - Proximity search (`lat=12.9716&lon=77.5946&radius_km=30`) returns Bengaluru stations ordered by ascending `distance_km`.
       - Bounding box (`bbox=72.7,18.8,73.9,19.3`) returns Mumbai/Pune corridor stations within bounds and rejects malformed `bbox` (`422`) or unpaired `lat` without `lon` (`422`).
       - Connector compatibility (`vehicle_id` for Tata Nexon.ev `CCS2`, Ather 450X `LECCS`, TVS iQube `15A-AC-Socket`): verify each EV matches only compatible stations and Tata Ultra bus (`max_ac_kw=None`) does not treat AC-only `Type 2` as fast DC compatible.
       - Static-vs-live separation: verify EVERY seeded station returns `is_live_verified is False`, `availability_status in {"unknown", "unavailable"}`, `last_live_check_at is None`, and non-empty `live_status_disclosure`.
       - OCM attribution test: insert one synthetic OCM-sourced test row (`source_type="open_charge_map"`) in the isolated test DB and confirm `attributions` includes `"Open Charge Map (CC BY 4.0)"`.
    3. Test `POST /api/v1/stations/along-route` and `POST /api/v1/routes/plan` integration:
       - Build a Bengaluru -> Chennai corridor polyline passing near Hosur, Krishnagiri, Vellore, and Sriperumbudur.
       - With Tata Nexon.ev at `starting_soc_percent=35.0` and `low_battery_threshold_percent=20.0`, verify `charging_stop_needed=True` and `charging_stop_recommendations` recommends compatible `CCS2` station(s) along the corridor ordered by `route_progress_km`, each carrying `is_live_verified=False`.
       - With high starting SoC (`starting_soc_percent=95.0`) on a short 30 km Bengaluru hop, verify `charging_stop_needed=False` and `charging_stop_recommendations == []`.
       - Verify `POST /api/v1/routes/plan` (using mocked `OSRMProvider` via `httpx.MockTransport` on Bengaluru -> Chennai) populates `charging_stops` on `RouteOption` when SoC drops below buffer.
    4. Run full `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.

    AVOID: Mutating `backend/voltpath.db` in tests or calling public OSRM/OCM servers.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All tests in `tests/test_stations_api.py` and the full backend `pytest` suite pass inside `backend/.venv`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `GET /api/v1/stations` filters cleanly by proximity, bbox, search query, connector, and EV compatibility
- [ ] All station responses strictly separate static metadata from `is_live_verified=False` / `unknown` availability
- [ ] `POST /api/v1/stations/along-route` and `POST /api/v1/routes/plan` recommend compatible stops when projected SoC drops below safety threshold
- [ ] Full `pytest tests -v` passes with zero live external requests

## Success Criteria
- [ ] `app.openapi()['paths']` includes `/api/v1/stations` and `/api/v1/stations/along-route`
- [ ] `pytest tests -v` passes completely across Phases 1–4
- [ ] Zero fabricated live charger occupancy anywhere in code or tests
