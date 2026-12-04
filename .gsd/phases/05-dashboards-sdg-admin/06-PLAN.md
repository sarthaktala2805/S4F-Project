---
phase: 5
plan: 06
wave: 4
depends_on: ["01", "04"]
files_modified:
  - backend/app/schemas/admin.py
  - backend/app/services/admin_service.py
  - backend/app/api/v1/reports.py
  - backend/app/api/v1/admin.py
  - backend/app/seeds/create_admin.py
  - backend/app/seeds/__init__.py
  - backend/app/main.py
  - backend/tests/test_admin_and_reports_api.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "POST /api/v1/reports and GET /api/v1/reports/mine allow authenticated users (user, partner, admin) to submit and track data-correction reports on vehicle, station, or route targets (401 unauthenticated, 404 when target_id does not exist)"
    - "All /api/v1/admin/* endpoints are strictly protected by require_roles('admin'), returning 401 when unauthenticated and 403 for user and partner accounts"
    - "Admin EV/Station management preserves nullability for unverified specs, blocks simulated live charger occupancy when is_live_verified=False (422), prevents admin self-demotion/self-deactivation (422), verifies/rejects SDG partners, moderates reports, and inspects MLModel rows while blocking synthetic_test_fixture activation (422) and never fabricating ML metrics"
    - "app.openapi()['paths'] registers /api/v1/reports and /api/v1/admin/* endpoints, python -m app.seeds.create_admin --help exits 0, and pytest tests -v passes"
  artifacts:
    - path: "backend/app/schemas/admin.py"
      provides: "Pydantic v2 contracts for Report submission/review, Admin overview, EV/Station CRUD, User role updates, SDG verification, and ML model inspection/evaluation"
    - path: "backend/app/services/admin_service.py"
      provides: "Business logic and strict honesty/integrity guards for reports and admin operations"
    - path: "backend/app/api/v1/reports.py"
      provides: "FastAPI router for /api/v1/reports"
    - path: "backend/app/api/v1/admin.py"
      provides: "Role-protected FastAPI router for /api/v1/admin/*"
    - path: "backend/app/seeds/create_admin.py"
      provides: "CLI utility to bootstrap or promote an admin user safely without hardcoded credentials"
    - path: "backend/tests/test_admin_and_reports_api.py"
      provides: "Comprehensive RBAC, report moderation, station honesty, EV provenance, and ML integrity tests"
  key_links:
    - from: "backend/app/api/v1/admin.py"
      to: "backend/app/api/deps.py"
      via: "Router-level or endpoint-level Depends(require_roles('admin')) enforcing strict admin RBAC"
    - from: "backend/app/api/v1/reports.py"
      to: "backend/app/services/admin_service.py"
      via: "Authenticated report submission validating vehicle/station/route targets"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/reports.py & backend/app/api/v1/admin.py"
      via: "Mounting /api/v1/reports and /api/v1/admin routers"
---

# Plan 5.06: Milestone 5C (Part 1) — Community Reports (`/api/v1/reports`) & Role-Protected Admin Backend (`/api/v1/admin/*`)

## Objective
Implement community data-correction reporting (`/api/v1/reports`) and the strictly role-protected Admin governance backend (`/api/v1/admin/*`), plus a safe CLI admin bootstrapper (`create_admin.py`), enforcing strict data provenance, static-vs-live charger honesty, self-protection on user management, and real-data-only ML inspection/evaluation.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/api/deps.py
- backend/app/models/report.py
- backend/app/models/vehicle.py
- backend/app/models/station.py
- backend/app/models/ml_model.py
- backend/app/models/sdg.py
- backend/app/models/user.py
- backend/ml/train_ved_energy_model.py
- backend/app/main.py

## Tasks

<task type="auto">
  <name>Create Admin & Reports Pydantic schemas and CLI admin bootstrap utility</name>
  <files>
    backend/app/schemas/admin.py
    backend/app/seeds/create_admin.py
    backend/app/seeds/__init__.py
  </files>
  <action>
    Define strict schemas for reports and admin operations, and provide a safe CLI utility for creating a local admin account without committing default admin passwords.

    Steps:
    1. Create `backend/app/schemas/admin.py`:
       - Reports: `ReportTargetType = Literal["vehicle", "station", "route"]`, `ReportStatus = Literal["open", "under_review", "resolved", "rejected"]`.
         - `ReportCreate`: `target_type: ReportTargetType`, `target_id: int | None = Field(default=None, gt=0)`, `field_name: str | None = Field(default=None, max_length=100)`, `suggested_value: str | None = Field(default=None, max_length=512)`, `description: str = Field(min_length=5, max_length=2000)`, `source_url: str | None = Field(default=None, max_length=1024)` (validate `http://`/`https://` when non-null).
         - `ReportReviewUpdate`: `status: ReportStatus`, `admin_notes: str | None = Field(default=None, max_length=2000)`.
         - `ReportResponse`: full `Report` fields + optional `reporter_email: str | None = None`.
       - Admin Overview: `AdminOverviewResponse` with counts (`users_count`, `active_users_count`, `vehicles_count`, `stations_count`, `live_verified_stations_count`, `sdg_partners_count`, `pending_sdg_partners_count`, `sdg_collaborations_count`, `total_reports_count`, `open_reports_count`, `ml_models_count`, `active_ml_model_version`, `provenance_status_counts: dict[str, int]`).
       - Admin EV CRUD: `AdminProvenanceUpsert` (`field_name`, `provenance_status`, `source_url`, `source_type`, `market_country`, `model_year`, `notes`), `AdminVehicleCreate` & `AdminVehicleUpdate` (preserving all numeric technical fields as optional/nullable `None` — never defaulting missing specs to `0`!), reusing `VehicleDetailResponse`.
       - Admin Station CRUD: `AdminConnectorInput` (`connector_type`, `power_kw: float | None = None`, `count: int | None = None`, `provenance_status: StationProvenanceStatus = "unknown"`), `AdminStationCreate` & `AdminStationUpdate` (defaulting `is_live_verified: bool = False`, `availability_status: StationAvailabilityStatus = "unknown"`, `last_live_check_at: datetime | None = None`), reusing `ChargingStationResponse`.
       - Admin User Management: `AdminUserUpdate` (`role: UserRole | None = None`, `is_active: bool | None = None`), `AdminUserListResponse` using `UserResponse` (never `password_hash`).
       - Admin SDG Verification: `AdminSDGVerifyUpdate` (`verification_status: SDGVerificationStatus`).
       - Admin ML Inspection & Real-Data Evaluation: `AdminMLActivateUpdate` (`is_active: bool`), `AdminMLEvaluateRequest` (`static_path: str`, `dynamic_paths: list[str] = Field(min_length=1)`, `version: str`, `activate: bool = False`), `AdminMLModelListResponse` (models + `policy_notice`).
    2. Create `backend/app/seeds/create_admin.py`:
       - CLI (`python -m app.seeds.create_admin --email <email> --password <pw> --full-name <name> [--promote]`) using `hash_password` from `app.core.security`. Never hardcode a default password literal in code; require `--password` or `VOLTPATH_ADMIN_PASSWORD` env var (min 12 chars recommended, min 8 enforced).
       - Expose `upsert_admin_user(db: Session, *, email: str, password: str, full_name: str) -> User`.
    3. Export `upsert_admin_user` lazily in `backend/app/seeds/__init__.py` (matching existing lazy pattern so `--help` emits zero `runpy` warnings).

    AVOID: Auto-seeding a hardcoded default admin account in `main.py` or hardcoding default admin passwords in source files.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.schemas.admin import AdminOverviewResponse, AdminStationCreate, AdminVehicleCreate, ReportCreate; print('ADMIN_SCHEMAS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m app.seeds.create_admin --help ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    Admin & report schemas import cleanly and `python -m app.seeds.create_admin --help` exits `0` without warnings.
  </done>
</task>

<task type="auto">
  <name>Implement admin_service.py, /api/v1/reports, and role-protected /api/v1/admin/* routers in main.py</name>
  <files>
    backend/app/services/admin_service.py
    backend/app/api/v1/reports.py
    backend/app/api/v1/admin.py
    backend/app/main.py
  </files>
  <action>
    Implement service functions with strict honesty/governance checks and wire both `/api/v1/reports` and `/api/v1/admin`.

    Steps:
    1. Create `backend/app/services/admin_service.py`:
       - Exceptions: `AdminNotFoundError(LookupError)` (`404`), `AdminValidationError(ValueError)` (`422`).
       - Reports:
         - `submit_report(db, current_user, payload)`: if `payload.target_id is not None`, validate existence of `Vehicle`, `ChargingStation`, or `SavedRoute` (raising `AdminNotFoundError` if absent); create `Report(reporter_user_id=current_user.id, status="open", ...)`.
         - `list_user_reports(db, user_id)` and `admin_list_reports(db, status=None, target_type=None)` and `admin_review_report(db, admin_user, report_id, payload)` (sets `reviewed_by_user_id=admin_user.id`, `reviewed_at=datetime.now(timezone.utc)`).
       - Overview: `get_admin_overview(db)` counting tables + `vehicle_spec_provenance` statuses + `is_live_verified == True` stations.
       - EVs: `admin_create_vehicle`, `admin_update_vehicle`, `admin_delete_vehicle` (reusing `_to_vehicle_detail` from `app.api.v1.vehicles`; upsert `VehicleSpecProvenance` entries by `(vehicle_id, field_name)`; never auto-fill null specs).
       - Charging Stations: `admin_create_station`, `admin_update_station`, `admin_delete_station`:
         - Enforce static-vs-live separation: if `not is_live_verified` and `availability_status not in ("unknown", "unavailable")`, raise `AdminValidationError("Cannot mark availability_status as available/occupied/offline when is_live_verified is false.")`! If `is_live_verified=True` and `last_live_check_at is None`, raise `AdminValidationError("last_live_check_at is required when is_live_verified is true.")`.
         - Reuse `sync_station_connectors` from `app.seeds.station_seed_loader` and `_to_station_response` from `app.services.station_finder` so connector sync and `live_status_disclosure` remain 100% consistent!
       - Users: `admin_list_users`, `admin_update_user(db, admin_user, target_user_id, payload)`: raise `AdminValidationError` if `target_user_id == admin_user.id` and (`payload.is_active is False` or (`payload.role is not None and payload.role != "admin"`)) so admins cannot lock themselves out.
       - SDG Partners: `admin_list_sdg_partners`, `admin_verify_sdg_partner`.
       - ML Models:
         - `admin_list_ml_models(db)` returning all `MLModel` rows ordered by `is_active DESC, trained_at DESC` + honest policy notice.
         - `admin_set_ml_model_active(db, model_id, is_active)`: if `is_active` is `True`, inspect `model.real_validation_metrics.get("dataset_origin")`; if `"synthetic_test_fixture"`, raise `AdminValidationError("Refusing to activate synthetic_test_fixture ML model in production registry.")`! When activating a valid model, set other models `is_active=False` and target `is_active=True` atomically.
         - `admin_evaluate_real_ved_model(db, payload)`: validate `static_path` and `dynamic_paths` exist as real files inside `backend/` or explicit existing paths, reject filenames/origins labeled `"synthetic"` or `"fixture"`, and call `train_and_evaluate_ved_model` + `register_ml_model_in_db(..., allow_fixture_for_test=False)` from `ml.train_ved_energy_model`! If any path does not exist, raise `AdminValidationError` explaining that authentic `gsoh/VED` files must be downloaded locally — NEVER fabricate metrics!
    2. Create `backend/app/api/v1/reports.py` (`router = APIRouter()`):
       - `POST ""` (`201`, `Depends(get_current_user)`), `GET "/mine"` (`Depends(get_current_user)`).
    3. Create `backend/app/api/v1/admin.py` (`router = APIRouter(dependencies=[Depends(require_roles("admin"))])`):
       - `GET /overview`
       - `POST /vehicles` (`201`), `PATCH /vehicles/{vehicle_id}`, `DELETE /vehicles/{vehicle_id}` (`204`)
       - `POST /stations` (`201`), `PATCH /stations/{station_id}`, `DELETE /stations/{station_id}` (`204`)
       - `GET /users`, `PATCH /users/{user_id}`
       - `GET /sdg/partners`, `PATCH /sdg/partners/{partner_id}/verify`
       - `GET /reports`, `PATCH /reports/{report_id}`
       - `GET /ml-models`, `PATCH /ml-models/{model_id}/activate`, `POST /ml-models/evaluate`
    4. Mount `reports_router` at `/api/v1/reports` and `admin_router` at `/api/v1/admin` in `backend/app/main.py`.

    AVOID: Duplicating connector-sync or station-response logic (reuse `sync_station_connectors` and `station_finder` helpers); AVOID letting an admin route omit `require_roles("admin")` (applying it as a router-level dependency guarantees every endpoint under `/api/v1/admin` enforces it).
    AVOID: Fabricating or returning mock ML metrics in `/api/v1/admin/ml-models/evaluate`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); required = {'/api/v1/reports', '/api/v1/reports/mine', '/api/v1/admin/overview', '/api/v1/admin/vehicles', '/api/v1/admin/stations', '/api/v1/admin/users', '/api/v1/admin/sdg/partners', '/api/v1/admin/reports', '/api/v1/admin/ml-models', '/api/v1/admin/ml-models/evaluate'}; assert required.issubset(paths), paths; assert 'VoltPath AI' not in json.dumps(schema); print('ADMIN_REPORTS_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/api/v1/reports` and all `/api/v1/admin/*` endpoints are registered in `app.openapi()['paths']` with router-level `require_roles('admin')` protection.
  </done>
</task>

<task type="auto">
  <name>Write RBAC and governance pytest tests for /api/v1/reports and /api/v1/admin/* and run pytest</name>
  <files>
    backend/tests/test_admin_and_reports_api.py
  </files>
  <action>
    Write comprehensive integration tests in `backend/tests/test_admin_and_reports_api.py`.

    Steps:
    1. Set up isolated Alembic-migrated SQLite DB fixture seeded with `seed_ev_catalog`, `seed_india_stations`, `seed_sdg_hub`, and helper users (`user`, `partner`, `admin` via `upsert_admin_user`).
    2. Test RBAC enforcement across ALL `/api/v1/admin/*` routes (`overview`, `vehicles`, `stations`, `users`, `sdg/partners`, `reports`, `ml-models`):
       - Unauthenticated -> `401`
       - `user` token -> `403`
       - `partner` token -> `403`
    3. Test `/api/v1/reports`:
       - Unauthenticated `POST /api/v1/reports` -> `401`
       - Authenticated `user` submits report on valid `vehicle` and `station` -> `201` (`status="open"`), non-existent `target_id` -> `404`
       - `GET /api/v1/reports/mine` returns only that user's reports
       - `admin` reviews report via `PATCH /api/v1/admin/reports/{id}` -> `status="resolved"`, `reviewed_by_user_id` populated.
    4. Test Admin EV, Station, User, and SDG governance:
       - Create EV with missing specs (`drag_coefficient=None`, `max_dc_kw=None`) -> preserved as `null` (zero fabricated values).
       - Create station with `is_live_verified=False, availability_status="available"` -> rejected with `422`! Valid station with `is_live_verified=False, availability_status="unknown"` -> `201`.
       - Self-demote/self-deactivate admin -> rejected with `422`; update another user's role `user -> partner` -> `200`.
       - Verify pending SDG partner -> `200` (`verification_status="verified"`).
    5. Test Admin ML integrity:
       - Insert a `synthetic_test_fixture` `MLModel` row -> `PATCH /api/v1/admin/ml-models/{id}/activate` with `is_active=True` -> rejected with `422`!
       - `POST /api/v1/admin/ml-models/evaluate` with missing VED files -> returns `422` cleanly without fabricating metrics!
    6. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/tests/test_admin_and_reports_api.py` and the full backend `pytest` suite pass inside `backend/.venv`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] All `/api/v1/admin/*` endpoints strictly enforce `require_roles("admin")` (`401` unauthenticated, `403` for `user`/`partner`)
- [ ] Stations block fake live availability when `is_live_verified=False`, EVs preserve `null` missing specs, and ML endpoints block synthetic fixture activation and never fabricate metrics
- [ ] Authenticated users can submit correction reports on `vehicle`, `station`, or `route` via `/api/v1/reports`

## Success Criteria
- [ ] `app.openapi()['paths']` includes `/api/v1/reports`, `/api/v1/reports/mine`, and all `/api/v1/admin/*` paths
- [ ] `pytest tests -v` passes with zero regressions
