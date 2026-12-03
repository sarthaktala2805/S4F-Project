---
phase: 2
plan: 02
wave: 2
depends_on: ["01"]
files_modified:
  - backend/app/schemas/vehicle.py
  - backend/app/api/v1/vehicles.py
  - backend/app/main.py
  - backend/tests/test_vehicles_api.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "GET /api/v1/vehicles supports keyword search (q), multi-facet filters (category, market_country, connector, min_range_km), sorting, pagination, and returns available facet values"
    - "GET /api/v1/vehicles/{vehicle_id} returns full technical specs (preserving null for missing specs), 3D fallback flags, provenance_summary, and complete per-spec provenance_records (404 when not found)"
    - "GET /api/v1/vehicles/compare returns ordered side-by-side VehicleDetailResponse items and comparison_fields metadata for 2 to 4 vehicles (422 for <2 or >4 IDs, 404 if any ID missing)"
    - "Vehicle filtering works identically across SQLite and PostgreSQL without dialect-specific JSON operators"
    - "Real FastAPI TestClient + live Uvicorn verification pass against seeded Alembic-migrated SQLite DB"
  artifacts:
    - path: "backend/app/schemas/vehicle.py"
      provides: "Pydantic v2 vehicle list, detail, provenance, facets, and side-by-side comparison schemas"
    - path: "backend/app/api/v1/vehicles.py"
      provides: "FastAPI router exposing GET '', GET '/compare', and GET '/{vehicle_id}'"
    - path: "backend/app/main.py"
      provides: "FastAPI app mounting vehicles_router at /api/v1/vehicles"
    - path: "backend/tests/test_vehicles_api.py"
      provides: "Real integration and negative boundary tests for list/search/filter/detail/compare endpoints"
  key_links:
    - from: "backend/app/api/v1/vehicles.py"
      to: "backend/app/models/vehicle.py"
      via: "SQLAlchemy queries with selectinload(Vehicle.provenance_records)"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/vehicles.py"
      via: "application.include_router(vehicles_router, prefix='/api/v1/vehicles', tags=['vehicles'])"
---

# Plan 2.02: Global EV Explorer API (/api/v1/vehicles)

## Objective
Build the `/api/v1/vehicles` backend API endpoints for Milestone 2B: keyword search, multi-facet filtering (`category`, `market_country`, `connector`, `min_range_km`), sorting/pagination, full vehicle detail with per-spec provenance citations, and side-by-side vehicle comparison (`2–4` EVs). Wire the router into `FastAPI` and prove behavior with real database integration tests and a live Uvicorn check.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- backend/app/models/vehicle.py
- backend/app/seeds/ev_seed_loader.py
- backend/app/main.py
- backend/app/db/session.py

## Tasks

<task type="auto">
  <name>Define Pydantic v2 vehicle, provenance, facet, and comparison schemas</name>
  <files>
    backend/app/schemas/vehicle.py
  </files>
  <action>
    Create `backend/app/schemas/vehicle.py` defining strictly typed Pydantic v2 response contracts matching `Vehicle`, `VehicleSpecProvenance`, and the frontend Explorer/Detail/Compare UI needs.

    Steps:
    1. Define `VehicleCategory`, `ProvenanceStatus`, and `ProvenanceSourceType` `Literal[...]` aliases matching `VEHICLE_CATEGORIES`, `PROVENANCE_STATUSES`, and `PROVENANCE_SOURCE_TYPES` in `app.models.vehicle`.
    2. Define `ProvenanceSummary`: `verified_count: int`, `estimated_count: int`, `unknown_count: int`, `unavailable_count: int`, `total_fields: int`.
    3. Define `VehicleSpecProvenanceResponse` (`ConfigDict(from_attributes=True)`): `id: int`, `field_name: str`, `provenance_status: ProvenanceStatus`, `source_url: str | None`, `source_type: ProvenanceSourceType | None`, `market_country: str | None`, `model_year: int | None`, `last_verified_at: datetime | None`, `notes: str | None`.
    4. Define `VehicleSummaryResponse` (`ConfigDict(from_attributes=True)`):
       - Identity & metadata: `id`, `make`, `model`, `variant`, `model_year`, `market_country`, `category`.
       - Technical specs (all preserving `| None` without defaults): `battery_capacity_kwh`, `usable_battery_kwh`, `claimed_range_km`, `range_test_cycle`, `motor_power_kw`, `curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`, `max_ac_kw`, `max_dc_kw`, `supported_connectors: list[str] | None`.
       - 3D mapping: `model_3d_category`, `model_3d_asset_url`, `is_generic_3d_fallback: bool`.
       - `provenance_summary: ProvenanceSummary`.
    5. Define `VehicleDetailResponse(VehicleSummaryResponse)`: adds `created_at: datetime` and `provenance_records: list[VehicleSpecProvenanceResponse]`.
    6. Define `VehicleFacetsResponse`: `categories: list[VehicleCategory]`, `market_countries: list[str]`, `connectors: list[str]`.
    7. Define `VehicleListResponse`: `items: list[VehicleSummaryResponse]`, `total: int`, `limit: int`, `offset: int`, `available_facets: VehicleFacetsResponse`.
    8. Define `ComparisonFieldMeta`: `field_name: str`, `label: str`, `unit: str | None`, `group: str` (covering identity + the 11 technical specs) and `VehicleCompareResponse`: `vehicles: list[VehicleDetailResponse]`, `comparison_fields: list[ComparisonFieldMeta]`.

    AVOID: Coercing `None` numeric specs to `0` or `"N/A"` in Pydantic defaults; every missing technical spec must serialize as JSON `null`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.schemas.vehicle import VehicleListResponse, VehicleDetailResponse, VehicleCompareResponse, ProvenanceSummary; s = ProvenanceSummary(verified_count=6, estimated_count=1, unknown_count=3, unavailable_count=1, total_fields=11); assert s.total_fields == 11; print('VEHICLE_SCHEMAS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/app/schemas/vehicle.py` imports cleanly and models all list, facet, detail, provenance, and comparison responses with strict null preservation.
  </done>
</task>

<task type="auto">
  <name>Implement /api/v1/vehicles endpoints (list/search/filter, compare, detail) and mount router in main.py</name>
  <files>
    backend/app/api/v1/vehicles.py
    backend/app/main.py
  </files>
  <action>
    Implement the `/api/v1/vehicles` FastAPI router and mount it onto `create_app()` in `backend/app/main.py`.

    Steps:
    1. Create `backend/app/api/v1/vehicles.py` with `router = APIRouter()` and helpers:
       - `_build_provenance_summary(records)` counting `verified`, `estimated`, `unknown`, and `unavailable` statuses across `records`.
       - `_order_provenance_records(records)` ordering by `TRACKED_SPEC_FIELDS` canonical order (then alphabetical fallback).
       - `_compute_available_facets(db: Session) -> VehicleFacetsResponse` querying all `Vehicle` rows to collect canonical `categories` present (or ordered by `VEHICLE_CATEGORIES`), sorted unique `market_countries` (non-null), and sorted unique `supported_connectors` strings.
       - **Important Route Order**: Declare `GET ""` and `GET "/compare"` BEFORE `GET "/{vehicle_id}"` so `/api/v1/vehicles/compare` never collides with integer `{vehicle_id}` parsing!
    2. Implement `GET ""` (`response_model=VehicleListResponse`):
       - Query params:
         - `q: str | None = Query(default=None)` -> trim; if non-empty, case-insensitive `ilike(f"%{q}%")` across `Vehicle.make`, `Vehicle.model`, `Vehicle.variant`, `Vehicle.market_country`, `Vehicle.category`.
         - `category: list[str] | None = Query(default=None)` -> split any comma-separated values, trim/lowercase, validate every value is in `VEHICLE_CATEGORIES` (raise `HTTPException(422, detail=...)` on unknown category), filter `Vehicle.category.in_(parsed_categories)`.
         - `market_country: str | None = Query(default=None)` -> trim; if non-empty, case-insensitive `ilike(f"%{market_country}%")`.
         - `connector: str | None = Query(default=None)` -> trim; perform portable case-insensitive check against `vehicle.supported_connectors` in Python over the SQL-filtered set before computing `total` and slicing `[offset : offset + limit]` (ensures identical behavior on SQLite and PostgreSQL without dialect-specific JSON operators!).
         - `min_range_km: float | None = Query(default=None, ge=0)` -> filter `Vehicle.claimed_range_km.is_not(None) & (Vehicle.claimed_range_km >= min_range_km)` so `null` range vehicles do not falsely satisfy `min_range_km`.
         - `sort_by: Literal["make", "range_desc", "battery_desc", "year_desc"] = Query(default="make")` -> deterministic SQL/Python ordering (`nulls_last` semantics for descending numeric sorts!).
         - `limit: int = Query(default=24, ge=1, le=100)`, `offset: int = Query(default=0, ge=0)`.
       - Eager-load `selectinload(Vehicle.provenance_records)` to avoid N+1 queries and return `VehicleListResponse`.
    3. Implement `GET "/compare"` (`response_model=VehicleCompareResponse`):
       - Accept `ids: list[str] = Query(..., description="2 to 4 vehicle IDs (repeated or comma-separated)")`.
       - Parse comma-separated and repeated IDs into deduplicated ordered `list[int]` (preserving request order). Raise `422` if any token is non-integer, or if `len(vehicle_ids) < 2` or `len(vehicle_ids) > 4`.
       - Query matching `Vehicle` rows with `selectinload(Vehicle.provenance_records)`. If any requested ID is missing, raise `404` listing missing IDs.
       - Return `VehicleCompareResponse` with vehicles in requested order and canonical `comparison_fields` metadata (`COMPARISON_FIELDS`).
    4. Implement `GET "/{vehicle_id}"` (`response_model=VehicleDetailResponse`):
       - Path param `vehicle_id: int`. Fetch `Vehicle` with `selectinload(Vehicle.provenance_records)`; raise `404` if not found; return `VehicleDetailResponse`.
    5. Update `backend/app/main.py` to import `vehicles_router` from `app.api.v1.vehicles` and call:
       `application.include_router(vehicles_router, prefix="/api/v1/vehicles", tags=["vehicles"])`.

    AVOID: Using PostgreSQL-only `@>` JSON operators or SQLite-only `json_each` in `connector` filtering; AVOID declaring `/{vehicle_id}` before `/compare`; AVOID leaking `"VoltPath AI"` in OpenAPI summaries/descriptions.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.main import app; from app.api.v1.vehicles import router as vr; r_paths = [r.path for r in vr.routes]; assert r_paths.index('/compare') < r_paths.index('/{vehicle_id}'), r_paths; paths = set(app.openapi()['paths'].keys()); assert {'/api/v1/vehicles', '/api/v1/vehicles/compare', '/api/v1/vehicles/{vehicle_id}'}.issubset(paths), paths; print('VEHICLE_ROUTES_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/api/v1/vehicles`, `/api/v1/vehicles/compare`, and `/api/v1/vehicles/{vehicle_id}` are properly ordered, mounted on FastAPI, and verified in `app.routes`.
  </done>
</task>

<task type="auto">
  <name>Write and run API integration tests and live Uvicorn check for /api/v1/vehicles</name>
  <files>
    backend/tests/test_vehicles_api.py
  </files>
  <action>
    Write comprehensive API integration and boundary tests in `backend/tests/test_vehicles_api.py`, then execute the full `pytest` suite and verify live Uvicorn HTTP responses against seeded `backend/voltpath.db`.

    Steps:
    1. Create `backend/tests/test_vehicles_api.py` using an isolated `tmp_path` SQLite DB upgraded with Alembic (`command.upgrade(cfg, "head")`), seeded via real `seed_ev_catalog(session)`, overriding `get_db` on `app` cleanly (`app.dependency_overrides.clear()` in `finally`).
    2. Test all positive & negative behaviors:
       - **List & facets (`GET /api/v1/vehicles`)**: returns `total >= 16`, `available_facets.categories` covers all 8 EV categories, `market_countries` and `connectors` are populated.
       - **All 8 category filters**: iterate over all 8 `VEHICLE_CATEGORIES`, call `GET /api/v1/vehicles?category={cat}`, verify `total >= 2` and every returned item has `category == cat`. Also verify multi-category `?category=car,two_wheeler` and invalid category `?category=spaceship` -> `422`.
       - **Keyword search & multi-facet filter**: test `q=Ather`, `market_country=India`, `connector=CCS2`, `min_range_km=300`, and combined filters (`category=car&market_country=India&connector=CCS2`). Also insert or inspect a vehicle with `claimed_range_km=None` and verify `min_range_km=1` excludes `NULL` range rows!
       - **Sorting & pagination**: test `limit=5&offset=0` vs `offset=5`, plus `sort_by=range_desc` (verifying non-decreasing descending order with nulls last).
       - **Detail endpoint (`GET /api/v1/vehicles/{id}`)**: verify full specs, `null` preservation for unverified fields (e.g. `drag_coefficient` is `None` on two-wheeler/bus), `is_generic_3d_fallback is True`, `provenance_summary`, and full `provenance_records` with `source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, `provenance_status`. Verify unknown ID `/api/v1/vehicles/999999` -> `404`.
       - **Compare endpoint (`GET /api/v1/vehicles/compare`)**: test both `?ids=1,2` and `?ids=1&ids=2&ids=3`, asserting response order matches input IDs and includes `comparison_fields` + full provenance. Test negative boundaries: 1 ID -> `422`, 5 IDs -> `422`, non-numeric ID -> `422`, nonexistent ID -> `404`.
       - **Brand check**: assert `"VoltPath AI"` does not appear in serialized `/api/v1/vehicles` responses.
    3. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.
    4. Start Uvicorn temporarily on `127.0.0.1:8012` against `backend/voltpath.db`, verify `GET /api/v1/vehicles`, `GET /api/v1/vehicles/1`, and `GET /api/v1/vehicles/compare?ids=1,2` return HTTP `200`, and stop the server cleanly in `finally`.

    AVOID: Mocking database queries or `seed_ev_catalog`; all tests must execute against a real Alembic-migrated SQLite DB and FastAPI `TestClient`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } ; $proc = Start-Process -FilePath ".\.venv\Scripts\python.exe" -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8012" -PassThru -WindowStyle Hidden ; try { $ok = $false; for ($i=0; $i -lt 25; $i++) { Start-Sleep -Milliseconds 300; try { $list = Invoke-RestMethod -Uri "http://127.0.0.1:8012/api/v1/vehicles" -TimeoutSec 2; if ($list.total -ge 16) { $id1 = $list.items[0].id; $id2 = $list.items[1].id; $detail = Invoke-RestMethod -Uri "http://127.0.0.1:8012/api/v1/vehicles/$id1" -TimeoutSec 2; $cmp = Invoke-RestMethod -Uri "http://127.0.0.1:8012/api/v1/vehicles/compare?ids=$id1,$id2" -TimeoutSec 2; if ($detail.provenance_records.Count -ge 11 -and $cmp.vehicles.Count -eq 2) { $ok = $true; break } } } catch {} }; if (-not $ok) { throw "Live /api/v1/vehicles verification failed" }; Write-Output "LIVE_VEHICLES_API_OK" } finally { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force } } } finally { Pop-Location }
  </verify>
  <done>
    All `pytest` suites pass (Phase 1 + Milestone 2A + Milestone 2B) and live Uvicorn serves `/api/v1/vehicles`, `/api/v1/vehicles/{id}`, and `/api/v1/vehicles/compare` with real seeded provenance data.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `GET /api/v1/vehicles` supports search `q`, multi-facet filtering (`category`, `market_country`, `connector`, `min_range_km`), sorting, and pagination across all 8 EV categories
- [ ] `GET /api/v1/vehicles/{vehicle_id}` returns full specs, honest `null`s, and per-spec provenance records (`404` on unknown ID)
- [ ] `GET /api/v1/vehicles/compare` returns ordered side-by-side comparison for `2–4` EVs (`422` on invalid ID counts, `404` on missing ID)
- [ ] Full backend `pytest tests -v` and live Uvicorn API checks pass

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
