---
phase: 5
plan: 03
wave: 2
depends_on: ["01"]
files_modified:
  - backend/app/schemas/dashboard.py
  - backend/app/services/dashboard_service.py
  - backend/app/api/v1/dashboard.py
  - backend/app/main.py
  - backend/tests/test_dashboard_api.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "All /api/v1/dashboard/* endpoints require an authenticated active user via get_current_user (returning 401 when unauthenticated)"
    - "Cross-user access on user_vehicles, saved_routes, and journeys is strictly blocked with 403 Forbidden (and 404 Not Found for non-existent IDs)"
    - "Users can add/update/delete garage EVs (with atomic is_primary toggling), save/list/delete routes (validated GeoJSON LineString), log/update/delete journeys (with optional actual_kwh), and retrieve honest personal energy analytics"
    - "app.openapi()['paths'] includes /api/v1/dashboard/* routes and backend/tests/test_dashboard_api.py passes inside backend/.venv"
  artifacts:
    - path: "backend/app/schemas/dashboard.py"
      provides: "Pydantic v2 contracts for UserVehicle, SavedRoute, Journey, and EnergyAnalyticsSummary"
    - path: "backend/app/services/dashboard_service.py"
      provides: "Ownership-enforced CRUD operations and personal energy analytics aggregator"
    - path: "backend/app/api/v1/dashboard.py"
      provides: "FastAPI router for /api/v1/dashboard/*"
    - path: "backend/app/main.py"
      provides: "FastAPI app mounting dashboard_router at /api/v1/dashboard"
    - path: "backend/tests/test_dashboard_api.py"
      provides: "Integration tests for auth, CRUD, cross-user 403 isolation, primary garage toggle, and analytics"
  key_links:
    - from: "backend/app/api/v1/dashboard.py"
      to: "backend/app/services/dashboard_service.py"
      via: "get_current_user dependency passing current_user.id to all dashboard queries and mutations"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/dashboard.py"
      via: "application.include_router(dashboard_router, prefix='/api/v1/dashboard', tags=['dashboard'])"
---

# Plan 5.03: Milestone 5A (Part 2) — User Dashboard Backend API (`/api/v1/dashboard/*`)

## Objective
Implement the authenticated User Dashboard backend API (`/api/v1/dashboard/*`) enabling users to manage their EV garage (`user_vehicles`), saved routes (`saved_routes`), logged journeys (`journeys`), and personal energy analytics while enforcing strict per-user ownership isolation (`401`/`403`/`404`).

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- backend/app/api/deps.py
- backend/app/models/dashboard.py
- backend/app/models/vehicle.py
- backend/app/schemas/geojson.py
- backend/app/schemas/auth.py
- backend/app/main.py

## Tasks

<task type="auto">
  <name>Create Pydantic v2 dashboard schemas for Garage EVs, Saved Routes, Journeys, and Energy Analytics</name>
  <files>
    backend/app/schemas/dashboard.py
  </files>
  <action>
    Define strongly validated Pydantic v2 request and response schemas for Milestone 5A.

    Steps:
    1. Create `backend/app/schemas/dashboard.py`:
       - Reuse `GeoJsonLineString` from `app.schemas.geojson`, `UserResponse` from `app.schemas.auth`, and `VehicleSummaryResponse` / `VehicleCategory` from `app.schemas.vehicle` (or a compact `GarageVehicleBrief` schema containing `id`, `make`, `model`, `variant`, `model_year`, `category`, `battery_capacity_kwh`, `usable_battery_kwh`, `claimed_range_km`, `supported_connectors`, `model_3d_category`).
       - `RouteStrategy = Literal["shortest", "fastest", "energy_efficient", "balanced"]`, `CalculationMethod = Literal["physics", "ml_empirical"]`.
       - Garage EV schemas:
         - `UserVehicleCreate`: `vehicle_id: int = Field(gt=0)`, `nickname: str | None = Field(default=None, max_length=120)`, `current_soc_percent: float | None = Field(default=80.0, ge=0.0, le=100.0)`, `is_primary: bool = False`.
         - `UserVehicleUpdate`: `nickname: str | None = Field(default=None, max_length=120)`, `current_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)`, `is_primary: bool | None = None`.
         - `UserVehicleResponse`: `id`, `user_id`, `vehicle_id`, `nickname`, `current_soc_percent`, `is_primary`, `created_at`, `vehicle: GarageVehicleBrief`.
       - Saved Route schemas:
         - `SavedRouteCreate`: `vehicle_id: int | None = Field(default=None, gt=0)`, `name: str = Field(min_length=1, max_length=160)`, `origin_label: str`, `destination_label: str`, `origin_lat: float = Field(ge=-90.0, le=90.0)`, `origin_lon: float = Field(ge=-180.0, le=180.0)`, `destination_lat: float = Field(ge=-90.0, le=90.0)`, `destination_lon: float = Field(ge=-180.0, le=180.0)`, `route_geojson: GeoJsonLineString`, `strategy: RouteStrategy = "energy_efficient"`, `provider: str = Field(default="osrm", max_length=64)`, `distance_km: float = Field(gt=0.0)`, `duration_min: float = Field(gt=0.0)`, `predicted_kwh: float = Field(ge=0.0)`, `calculation_method: CalculationMethod = "physics"`, `starting_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)`, `estimated_end_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)`, `notes: str | None = Field(default=None, max_length=2000)`.
         - `SavedRouteResponse`: all stored fields + optional `vehicle_label: str | None = None` + `created_at`.
       - Journey schemas:
         - `JourneyCreate`: `vehicle_id: int | None = Field(default=None, gt=0)`, `saved_route_id: int | None = Field(default=None, gt=0)`, `title: str = Field(min_length=1, max_length=160)`, `origin_label: str`, `destination_label: str`, `route_geojson: GeoJsonLineString | None = None`, `strategy: RouteStrategy | None = None`, `distance_km: float = Field(gt=0.0)`, `duration_min: float | None = Field(default=None, gt=0.0)`, `predicted_kwh: float = Field(ge=0.0)`, `actual_kwh: float | None = Field(default=None, ge=0.0)`, `calculation_method: CalculationMethod = "physics"`, `start_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)`, `end_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)`, `ambient_temp_c: float | None = Field(default=None, ge=-40.0, le=60.0)`, `road_condition: str | None = Field(default=None, max_length=64)`, `notes: str | None = Field(default=None, max_length=2000)`, `traveled_at: datetime | None = None`.
         - `JourneyUpdate`: optional `title`, `actual_kwh`, `duration_min`, `start_soc_percent`, `end_soc_percent`, `notes`, `traveled_at`.
         - `JourneyResponse`: all stored fields + optional `vehicle_label: str | None = None`, `wh_per_km_predicted: float`, `wh_per_km_actual: float | None`, `created_at`.
       - Analytics & Summary schemas:
         - `MethodEnergyBreakdown`, `CategoryEnergyBreakdown`, `JourneyAnalyticsPoint`, `EnergyAnalyticsSummary`, and `DashboardSummaryResponse`.

    AVOID: Duplicating `GeoJsonLineString` validation logic (import from `app.schemas.geojson`).
    USE: Strip blank whitespace validators on required names/labels (`name`, `title`, `origin_label`, `destination_label`) rejecting blank-only strings with `422`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.schemas.dashboard import DashboardSummaryResponse, JourneyCreate, SavedRouteCreate, UserVehicleCreate; print('DASHBOARD_SCHEMAS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All dashboard schemas import cleanly and validate GeoJSON, SoC bounds, and non-blank text inputs.
  </done>
</task>

<task type="auto">
  <name>Implement ownership-enforced dashboard_service.py and mount /api/v1/dashboard router in main.py</name>
  <files>
    backend/app/services/dashboard_service.py
    backend/app/api/v1/dashboard.py
    backend/app/main.py
  </files>
  <action>
    Implement the service layer with strict user ownership checks and mount the `/api/v1/dashboard` endpoints.

    Steps:
    1. Create `backend/app/services/dashboard_service.py`:
       - Define `DashboardNotFoundError(LookupError)` -> maps to `404`, and `DashboardOwnershipError(PermissionError)` -> maps to `403`.
       - Shared ownership helper `_get_owned_entity(db, model_cls, entity_id, user_id, entity_label)`: fetches `row = db.get(model_cls, entity_id)`; raises `DashboardNotFoundError` if `None`; raises `DashboardOwnershipError` if `row.user_id != user_id`.
       - Garage CRUD (`list_user_vehicles`, `add_user_vehicle`, `update_user_vehicle`, `delete_user_vehicle`):
         - Verify referenced `Vehicle` exists in catalog (else `DashboardNotFoundError`).
         - When adding or updating with `is_primary=True`, clear `is_primary=False` on all other `UserVehicle` rows owned by that user in the same transaction before committing.
       - Saved Routes CRUD (`list_saved_routes`, `create_saved_route`, `delete_saved_route`):
         - If `vehicle_id` is supplied, verify `Vehicle` exists (`DashboardNotFoundError`).
         - Store `payload.route_geojson.model_dump()` as JSON.
       - Journeys CRUD (`list_journeys`, `create_journey`, `update_journey`, `delete_journey`):
         - If `vehicle_id` is supplied, verify `Vehicle` exists (`DashboardNotFoundError`).
         - If `saved_route_id` is supplied, enforce ownership via `_get_owned_entity(db, SavedRoute, payload.saved_route_id, user_id, "Saved route")` (`404`/`403`)!
         - Compute `wh_per_km_predicted = round((predicted_kwh * 1000.0) / distance_km, 2)` and `wh_per_km_actual` when `actual_kwh is not None`.
       - Analytics (`build_dashboard_summary(db, user)`):
         - Aggregate strictly over `user.id` records: counts, `primary_vehicle`, `total_distance_km`, `total_predicted_kwh`, `total_actual_kwh` (only when `logged_actual_count > 0`, else `None`), `average_predicted_wh_per_km`, `average_actual_wh_per_km`, `prediction_vs_actual_delta_percent` (computed strictly over trips that have BOTH `predicted_kwh > 0` and `actual_kwh is not None`, else `None`), `method_breakdown`, `category_breakdown`, and chronological `recent_journeys_series` (up to latest 20 trips).
    2. Create `backend/app/api/v1/dashboard.py` with `router = APIRouter()`:
       - Every endpoint injects `current_user: User = Depends(get_current_user)`.
       - `GET /summary`, `GET /vehicles`, `POST /vehicles` (`201`), `PATCH /vehicles/{user_vehicle_id}`, `DELETE /vehicles/{user_vehicle_id}` (`204`), `GET /routes`, `POST /routes` (`201`), `DELETE /routes/{route_id}` (`204`), `GET /journeys`, `POST /journeys` (`201`), `PATCH /journeys/{journey_id}`, `DELETE /journeys/{journey_id}` (`204`).
       - Translate `DashboardNotFoundError` -> `404` and `DashboardOwnershipError` -> `403`.
    3. Mount `dashboard_router` in `backend/app/main.py` at `prefix="/api/v1/dashboard", tags=["dashboard"]`.

    AVOID: Silently ignoring cross-user IDs or filtering `WHERE id = ? AND user_id = ?` without distinguishing 404 vs 403 when an explicit ownership boundary test expects `403` on another user's ID; AVOID fabricating `actual_kwh` when user did not log it (keep `None`).
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); required = {'/api/v1/dashboard/summary', '/api/v1/dashboard/vehicles', '/api/v1/dashboard/routes', '/api/v1/dashboard/journeys'}; assert required.issubset(paths), paths; assert 'VoltPath AI' not in json.dumps(schema); print('DASHBOARD_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All `/api/v1/dashboard/*` routes are registered in `app.openapi()['paths']` with `VoltPath` branding intact.
  </done>
</task>

<task type="auto">
  <name>Write pytest integration tests for /api/v1/dashboard/* (ownership, CRUD, analytics) and run pytest</name>
  <files>
    backend/tests/test_dashboard_api.py
  </files>
  <action>
    Write thorough integration tests in `backend/tests/test_dashboard_api.py` covering authentication, CRUD operations, cross-user ownership boundaries, primary garage toggling, and energy analytics accuracy.

    Steps:
    1. Create an isolated Alembic-migrated SQLite DB fixture seeded with `seed_ev_catalog` and helper to register/login User A and User B.
    2. Test unauthenticated access (`401`) across `GET /summary`, `GET/POST /vehicles`, `GET/POST /routes`, and `GET/POST /journeys`.
    3. Test Garage EVs lifecycle: add 2 EVs for User A, toggle `is_primary=True` on second EV and verify first EV becomes `is_primary=False`, update `current_soc_percent` & `nickname`, verify non-existent catalog `vehicle_id` -> `404`, verify User B gets `403` when patching/deleting User A's garage entry, and verify `404` on unknown `user_vehicle_id`.
    4. Test Saved Routes & Journeys lifecycle: save a GeoJSON route for User A, verify User B cannot reference User A's `saved_route_id` in `POST /journeys` (`403`) or delete User A's route (`403`), log 2 journeys (one with `actual_kwh=None`, one with `actual_kwh` logged, one `physics`, one `ml_empirical`), update `actual_kwh` via `PATCH`, and verify `GET /summary` returns exact totals, `logged_actual_count`, `average_predicted_wh_per_km`, `average_actual_wh_per_km`, and `method_breakdown` without division-by-zero errors even for empty User B.
    5. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.

    AVOID: Sharing state with `backend/voltpath.db` during `pytest` (always use `tmp_path` + `app.dependency_overrides[get_db]`).
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/tests/test_dashboard_api.py` and the full backend `pytest` suite pass inside `backend/.venv`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] All `/api/v1/dashboard/*` endpoints reject unauthenticated requests (`401`) and enforce per-user ownership (`403` cross-user, `404` missing)
- [ ] Garage EVs support atomic `is_primary` toggling, Saved Routes validate GeoJSON `LineString`, and Journeys track optional `actual_kwh`
- [ ] Personal energy analytics accurately summarizes distance, predicted vs. actual kWh, Wh/km, and method breakdown without fabricating missing actuals

## Success Criteria
- [ ] `app.openapi()['paths']` includes `/api/v1/dashboard/summary`, `/api/v1/dashboard/vehicles`, `/api/v1/dashboard/routes`, `/api/v1/dashboard/journeys`
- [ ] `pytest tests -v` passes with zero regressions
