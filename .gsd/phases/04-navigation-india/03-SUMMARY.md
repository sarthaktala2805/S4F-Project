# Summary — Plan 4.03: India Station Finder API & Route Charging-Stop Recommender

> **Phase**: 4 — Decoupled Routing, India Chargers & 2D/3D Navigation  
> **Plan**: 03 (`03-PLAN.md`)  
> **Status**: Complete (`3/3` tasks)

---

## Completed Tasks

| Task | Description | Commit | Status |
| :--- | :--- | :--- | :--- |
| 1 | Create station schemas, spatial/corridor `station_finder` service, and `/api/v1/stations` API endpoints | *Uncommitted (orchestrator-managed git)* | ✅ |
| 2 | Wire route charging-stop recommender cleanly into `POST /api/v1/routes/plan` | *Uncommitted (orchestrator-managed git)* | ✅ |
| 3 | Write offline `pytest` integration suite for `/api/v1/stations`, corridor stops, and `/api/v1/routes/plan` stop integration | *Uncommitted (orchestrator-managed git)* | ✅ |

### Details
1. **Station Schemas, Portable Spatial Finder & `/api/v1/stations` Endpoints**:
   - Created `backend/app/schemas/station.py` with `ChargingConnectorResponse`, `ChargingStationResponse` (strictly separating static metadata from `is_live_verified`, `availability_status`, `last_live_check_at`, and `live_status_disclosure`), `StationListResponse`, `AlongRouteStationsRequest` (using `GeoJsonLineString` from `app.schemas.geojson`), `ChargingStopRecommendation`, and `AlongRouteStationsResponse`.
   - Created `backend/app/services/station_finder.py` with SQLite/PostgreSQL-portable bounding-box prefilters, `haversine_km`, `polyline_cumulative_distances_km`, local equirectangular `point_to_polyline_distance_km`, connector alias normalization (`normalize_connector_type`), EV compatibility matcher (`evaluate_station_compatibility` handling exact connectors and `CCS2` + `max_ac_kw` `Type 2` AC fallback while rejecting `Type 2` when `max_ac_kw` is `None`), SoC-triggered multi-stop recommender (`find_stations_and_stops_along_route`), honest `estimated_charge_time_min` / `charge_time_disclosure` when rated kW is missing, and `Open Charge Map (CC BY 4.0)` attribution emission when OCM records are present.
   - Created `backend/app/api/v1/stations.py` exposing `GET /api/v1/stations` and `POST /api/v1/stations/along-route`, exported `station_finder` functions in `backend/app/services/__init__.py`, and mounted `stations_router` in `backend/app/main.py`.

2. **Route Planning Integration (`POST /api/v1/routes/plan`)**:
   - Updated `RouteOption` in `backend/app/schemas/routing.py` with typed `charging_stops: list[ChargingStopRecommendation]`, `corridor_station_count`, and `charging_warnings`.
   - Updated `plan_ev_routes` in `backend/app/services/routing_service.py` to invoke `find_stations_and_stops_along_route` when `include_charging_stops=True`, populate `charging_stop_needed`, `charging_stops`, `corridor_station_count`, and `charging_warnings`, degrade gracefully when `usable_battery_kwh_used` is `None`, and append `Open Charge Map (CC BY 4.0)` to `RoutePlanResponse.attribution` when corridor stations originate from OCM.

3. **Offline Integration Suite (`backend/tests/test_stations_api.py`)**:
   - Created `backend/tests/test_stations_api.py` on an isolated Alembic-migrated SQLite DB seeded with `seed_ev_catalog` and `seed_india_stations`.
   - Verified proximity sorting (`lat`/`lon`/`radius_km`), `bbox` bounds and `422`/`404` validation, EV connector compatibility (`Nexon.ev`, `Ather 450X`, `TVS iQube`, `Tata Ultra Electric`), strict static-vs-live separation (`is_live_verified=False`, `availability_status in {"unknown", "unavailable"}`), `Open Charge Map (CC BY 4.0)` attribution, along-route corridor recommendations, and `POST /api/v1/routes/plan` charging-stop integration via `httpx.MockTransport`.

---

## Deviations Applied

- **[Rule 1 - Bug] Prevented slow AC fallback kW masking unknown vehicle `max_dc_kw` on exact DC stops**: During initial test execution, `_select_best_charge_power` fell back to a station's secondary `Type 2` AC connector (`7.2 kW`) when evaluating a `CCS2` EV (`Tata Motors Nexon.ev`) whose `max_dc_kw` is `null` in `ev_seed.json`, producing `94.8 min` instead of disclosing the unknown DC charge rate. Updated `_select_best_charge_power` in `backend/app/services/station_finder.py` to evaluate effective kW strictly across the EV's exact matched connectors when `compatibility_match == "exact"` (using `Type 2` only when `compatibility_match == "ac_compatible"`). Re-verified all 81 tests pass.

---

## Files Changed

- `backend/app/schemas/station.py` — Created station, connector, along-route request/response, and charging-stop recommendation schemas.
- `backend/app/services/station_finder.py` — Created portable spatial search, connector compatibility matcher, and SoC-triggered charging-stop recommender.
- `backend/app/services/__init__.py` — Exported `station_finder` helpers.
- `backend/app/api/v1/stations.py` — Created FastAPI router for `GET /api/v1/stations` and `POST /api/v1/stations/along-route`.
- `backend/app/main.py` — Mounted `stations_router` at `/api/v1/stations`.
- `backend/app/schemas/routing.py` — Typed `RouteOption.charging_stops` as `list[ChargingStopRecommendation]` and added `corridor_station_count` and `charging_warnings`.
- `backend/app/services/routing_service.py` — Integrated `find_stations_and_stops_along_route` and OCM CC BY 4.0 attribution into `plan_ev_routes`.
- `backend/tests/test_stations_api.py` — Created offline integration tests covering station search, compatibility, static-vs-live honesty, along-route stops, and route-plan stop wiring.

---

## Verification

- Task 1 OpenAPI check (`backend\.venv\Scripts\python.exe`): `STATIONS_OPENAPI_OK` (`/api/v1/stations`, `/api/v1/stations/along-route`, `/api/v1/routes/plan` present; `"VoltPath AI"` absent). ✅ Passed
- Task 2 wiring check (`backend\.venv\Scripts\python.exe`): `ROUTE_STOP_WIRING_OK`. ✅ Passed
- Full backend suite (`backend\.venv\Scripts\python.exe -m pytest tests -v`): **81 passed, 2 warnings in 19.93s** (zero live external HTTP requests). ✅ Passed
