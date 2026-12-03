---
phase: 3
verified: 2026-12-03T22:44:00+05:30
status: passed
verdict: PASS
score: 23/23 must-haves verified
pass_count: 23
total_count: 23
is_re_verification: false
---

# Phase 3 Verification — Physics Calculator, Real-Data ML & Battery Estimator (Milestones 3A & 3B)

## Summary

- **Must-Haves Verified:** **23/23** (`PASS`)
- **Backend Test Suite (`.\.venv\Scripts\python.exe -m pytest tests -v`):** **54/54 passed** in `11.34s` (`test_auth.py` 7, `test_ev_seed.py` 14, `test_health.py` 5, `test_migrations_and_models.py` 5, `test_ml_pipeline.py` 7, `test_ml_predict_api.py` 5, `test_physics_and_range.py` 5, `test_vehicles_api.py` 6)
- **Alembic Schema & Drift Check (`alembic current`, `alembic check`):** `0002 (head)` — `No new upgrade operations detected.`
- **Production Database Cleanliness (`backend/voltpath.db`):** `alembic_version='0002'`, `vehicles=17`, `ml_models=0` (zero test-fixture ML models persisted in production DB)
- **ML CLI Check (`.\.venv\Scripts\python.exe -m ml.train_ved_energy_model --help`):** Exited `0` cleanly with zero `runpy` warnings; OpenAPI paths include `/api/v1/predict/physics`, `/api/v1/predict/range`, `/api/v1/predict/ml`, and `/api/v1/predict/models`
- **Frontend Test Suite (`npm run test` with `BypassSandbox: true`):** **4/4 test files, 19/19 tests passed** (`branding.test.tsx` 3, `vehicle-detail-compare.test.tsx` 5, `energy-estimator.test.tsx` 6, `vehicle-explorer.test.tsx` 5)
- **Frontend Production Build (`npm run build` with `BypassSandbox: true`):** Next.js `15.5.29` compiled in `955ms`, `7/7` static pages generated including `/estimate` (`13.4 kB`, `120 kB` First Load JS)
- **Frontend Typecheck (`npm run typecheck`):** `tsc --noEmit` exited `0`
- **Live Dual-Server Check (`uvicorn` `127.0.0.1:8016` + `next start` `127.0.0.1:3098`):** HTTP `200` on `/` and `/estimate`, HTTP `200` on `/api/v1/predict/models` (`total=0`, `active=False`), `/api/v1/predict/physics`, `/api/v1/predict/range` (round-trip 2 legs, `100.0 km`), and `/api/v1/predict/ml` (`fallback_triggered=True`, `method=physics`, `estimated — physics_model`); zero `"VoltPath AI"` strings
- **Official Logo & Branding Integrity:** `D:\S4F-Project\VoltPath_Neon_Emblem.png` and `D:\S4F-Project\frontend\public\VoltPath_Neon_Emblem.png` match byte-for-byte (`1,080,234` bytes, SHA-256 `0E76D19F946EA2CBBE87845B189EAD4D3E39F71A11BA150C1179614A507F0198`); `0` occurrences of `"VoltPath AI"` across `backend/app`, `backend/ml`, `backend/data`, and `frontend/src`

---

## Must-Haves

### Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | `POST /api/v1/predict/physics` computes deterministic longitudinal physics energy (aero drag, rolling resistance, grade climb, regen recovery, drivetrain losses, HVAC/aux, ambient temp adjustment) and labels every output `"estimated — physics_model"` | ✓ VERIFIED | Inspected `calculate_physics_energy` in [energy_physics.py](file:///d:/S4F-Project/backend/app/services/energy_physics.py#L180-L334) and [predict.py](file:///d:/S4F-Project/backend/app/api/v1/predict.py#L38-L50); verified 7-factor sum equality, `provenance_label == "estimated — physics_model"`, and boundary equations in `tests/test_physics_and_range.py` (`5/5` passed) plus live HTTP `200` check. |
| 2 | Missing/null EV specs (`curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`) are handled transparently via category-level engineering baselines and disclosed explicitly in `assumptions_used` without mutating stored EV records | ✓ VERIFIED | Inspected `CATEGORY_PHYSICS_BASELINES` (all 8 categories) and `_resolve_spec_with_assumption` in [energy_physics.py](file:///d:/S4F-Project/backend/app/services/energy_physics.py#L31-L173); `test_physics_endpoint_labeling_breakdown_and_null_spec_disclosures` asserts explicit `assumptions_used` entries while DB columns remain `None`. |
| 3 | `POST /api/v1/predict/range` computes battery `%` consumed, remaining SoC `%`, remaining km, and low-battery warnings for both single-leg and round-trip trips (reversing elevation gain/loss on the return leg) | ✓ VERIFIED | Inspected `estimate_battery_and_range` and `_estimate_legs_physics` in [battery_estimator.py](file:///d:/S4F-Project/backend/app/services/battery_estimator.py#L124-L442); `test_range_endpoint_capacity_sources_round_trip_and_warnings` verifies asymmetric/symmetric round-trip leg reversal, low-battery warning, and insufficient-battery warning; live `/range` returned `RANGE_RT_LEGS=2 TOTAL_KM=100.0`. |
| 4 | Missing `usable_battery_kwh` is handled honestly: derived conservatively (`0.92x`) when gross `battery_capacity_kwh` exists with explicit disclosure, or cleanly blocked when both usable and gross capacities are `null` unless user override is provided | ✓ VERIFIED | Inspected `_resolve_usable_battery` in [battery_estimator.py](file:///d:/S4F-Project/backend/app/services/battery_estimator.py#L45-L85); verified `"verified_usable_kwh"`, `"derived_from_gross_kwh"` (`0.92x`), `"unavailable_missing_capacity"` (`remaining_soc_percent=None`, `remaining_range_km=None`), and `"user_override"` in `test_range_endpoint_capacity_sources_round_trip_and_warnings`. |
| 5 | All `pytest` physics boundary tests, API integration tests, and `app.openapi()['paths']` route checks pass inside `backend/.venv` | ✓ VERIFIED | Ran `.\.venv\Scripts\python.exe -m pytest tests -v` (`54 passed`) and Python OpenAPI inspection (`PREDICT_PATHS: ['/api/v1/predict/ml', '/api/v1/predict/models', '/api/v1/predict/physics', '/api/v1/predict/range']`). |
| 6 | Python 3.14 ML dependencies (`numpy`, `pandas`, `scikit-learn`, `joblib`, `openpyxl`) are declared in `backend/requirements.txt` and installed cleanly in `backend/.venv` | ✓ VERIFIED | Verified [requirements.txt](file:///d:/S4F-Project/backend/requirements.txt#L13-L17) and ran import check in `backend/.venv` (`DEPS: 2.5.5 3.1.2 1.9.1 1.6.0 3.1.5`). |
| 7 | `ml_models` SQLAlchemy ORM model stores `version`, `algorithm`, `training_dataset_name`, `training_dataset_license`, `covered_categories`, `real_validation_metrics`, `limitations_disclosure`, `artifact_path`, `is_active`, `trained_at` | ✓ VERIFIED | Inspected `MLModel` in [ml_model.py](file:///d:/S4F-Project/backend/app/models/ml_model.py#L13-L42) and [__init__.py](file:///d:/S4F-Project/backend/app/models/__init__.py#L3-L14); verified `test_ml_model_defaults_and_unique_version` passed. |
| 8 | Alembic migration `0002` (revises `0001`) creates and downgrades `ml_models` cleanly on SQLite and generates valid PostgreSQL DDL (using `sa.false()` boolean defaults, zero `DEFAULT 0`/`1`) | ✓ VERIFIED | Inspected [0002_add_ml_models_table.py](file:///d:/S4F-Project/backend/alembic/versions/0002_add_ml_models_table.py#L15-L48); verified `test_alembic_upgrade_check_downgrade_and_reupgrade` and `test_postgresql_ddl_compilation_and_offline_alembic_sql` passed. |
| 9 | Local `backend/voltpath.db` upgrades cleanly to `0002 (head)` with zero Alembic schema drift | ✓ VERIFIED | Ran `.\.venv\Scripts\python.exe -m alembic current` (`0002 (head)`), `.\.venv\Scripts\python.exe -m alembic check` (`No new upgrade operations detected.`), and SQLite inspection (`alembic_version='0002'`, `ml_models=0`). |
| 10 | `backend/ml/train_ved_energy_model.py` ingests authentic `gsoh/VED` static XLSX (`VED_Static_Data_PHEV&EV.xlsx` / `VED_Static_Data_ICE&HEV.xlsx` via `openpyxl`) + dynamic CSV telemetry, defaults strictly to pure EVs (`EngineType == 'EV'`), evaluates via `GroupShuffleSplit` by `VehId` whenever `>= 2` vehicles exist, exports `.joblib` + provenance metadata JSON, and enforces `allow_fixture_for_test=False` production isolation | ✓ VERIFIED | Inspected [train_ved_energy_model.py](file:///d:/S4F-Project/backend/ml/train_ved_energy_model.py#L92-L663): validates `VehId`, `EngineType`, `Generalized_Weight[lb]` & `Outside Air Temperature[DegC]`, supports `.xlsx` via `openpyxl`, filters `allowed_types = {"EV"}` by default, uses `GroupShuffleSplit` grouped by `veh_id` when `unique_vehicles >= 2`, and rejects `dataset_origin != "authentic_ved"` unless `allow_fixture_for_test=True`. CLI `--help` exited `0`. |
| 11 | VED vs eVED repository and dataset-content license distinctions (`gsoh/VED` Apache 2.0 repo/dataset vs `zhangsl2013/eVED` external Bitbucket/OSM/Google Maps ToS) and narrow Ann Arbor / 2013 Nissan Leaf pure-EV limitations are explicitly recorded in constants, DB metadata, and documentation | ✓ VERIFIED | Verified `VED_DATASET_LICENSE`, `VED_COVERED_PROFILES`, and `VED_LIMITATIONS_DISCLOSURE` in [train_ved_energy_model.py](file:///d:/S4F-Project/backend/ml/train_ved_energy_model.py#L53-L83) and Section 2 & Section 4 of [README.md](file:///d:/S4F-Project/backend/ml/README.md#L33-L70). |
| 12 | `backend/ml/README.md` clearly documents acquiring `gsoh/VED`, license compliance, pure-EV vs PHEV handling, and running full VED training | ✓ VERIFIED | Inspected [README.md](file:///d:/S4F-Project/backend/ml/README.md#L1-L70): includes `git clone https://github.com/gsoh/VED.git`, `VED_Static_Data_PHEV&EV.xlsx`, Apache 2.0 vs Bitbucket/ODbL/Google Maps ToS table, PowerShell training CLI, and pure-EV policy. |
| 13 | Offline `pytest` suite verifies VED XLSX/CSV ingestion, ICE/PHEV exclusion, `GroupShuffleSplit` by `VehId`, artifact persistence, and isolated `tmp_path` `ml_models` DB registration using clearly labeled synthetic test fixtures | ✓ VERIFIED | Verified [ved_sample_static.csv](file:///d:/S4F-Project/backend/tests/fixtures/ved_sample_static.csv), [ved_sample_trips.csv](file:///d:/S4F-Project/backend/tests/fixtures/ved_sample_trips.csv), and all 7 tests in [test_ml_pipeline.py](file:///d:/S4F-Project/backend/tests/test_ml_pipeline.py) passed (`backend/voltpath.db` remains untouched with `0` `ml_models` rows). |
| 14 | `GET /api/v1/predict/models` returns registered `ml_models` ordered by active/`trained_at` with real validation metrics, dataset license, covered categories, and limitations disclosures (plus honest empty-state notice when none registered) | ✓ VERIFIED | Inspected `list_ml_models` in [predict.py](file:///d:/S4F-Project/backend/app/api/v1/predict.py#L80-L136); verified via `test_empty_model_registry_listing_and_ml_fallback`, `test_registered_ved_model_covered_profile_vs_uncovered_cars_and_all_seven_categories`, and live `GET /api/v1/predict/models` (`MODELS_TOTAL=0 ACTIVE=False`). |
| 15 | `POST /api/v1/predict/ml` uses the active real-data ML model ONLY when BOTH `vehicle.category` AND the specific vehicle/powertrain profile (`covered_profiles`) are covered by verified empirical scope (e.g., 2013 Nissan Leaf pure-EV scope for VED) and returns `"estimated — ml_model"` without a `50 Wh/km` clamping floor | ✓ VERIFIED | Inspected `_check_model_applicability` and `predict_energy_ml` in [ml_predictor.py](file:///d:/S4F-Project/backend/app/services/ml_predictor.py#L174-L456) (no `50 Wh/km` clamping floor; checks `math.isfinite(wh_per_km_raw) and wh_per_km_raw > 0.0`); verified sub-50 Wh/km (`24.5 Wh/km`) un-clamped prediction and 2013 Nissan Leaf ML inference in `tests/test_ml_predict_api.py` (`5/5` passed). |
| 16 | For any unsupported category OR any vehicle profile outside `covered_profiles` (including non-VED global cars like Tata Nexon.ev or IONIQ 5) OR when no active ML model is registered OR if model output is non-finite/non-positive, `POST /api/v1/predict/ml` strictly falls back to the Physics-Based Calculator (`"estimated — physics_model"`, `fallback_triggered=True`) with explicit disclosure | ✓ VERIFIED | Verified in `tests/test_ml_predict_api.py` across empty registry, `2024`/unknown-year Leaf, Nexon.ev, IONIQ 5, Tesla Model 3, all 7 non-car categories, `0.0`/`-15.0`/`NaN`/`Inf` outputs, missing `.joblib`, and non-`pure_ev` scope, plus live `/ml` HTTP `200` check (`ML_FALLBACK=True METHOD=physics`). |
| 17 | `POST /api/v1/predict/range` supports optional `prediction_mode` (`"physics"` vs `"ml_empirical"`) with consistent fallback & disclosure guarantees | ✓ VERIFIED | Inspected `estimate_battery_and_range` in [battery_estimator.py](file:///d:/S4F-Project/backend/app/services/battery_estimator.py#L202-L348) and `predict_range` in [predict.py](file:///d:/S4F-Project/backend/app/api/v1/predict.py#L52-L63); verified in `test_range_endpoint_ml_empirical_mode_covered_and_fallback` (`ml_empirical` single-leg/round-trip vs `two_wheeler` fallback vs `db=None`). |
| 18 | All `pytest` ML API integration tests, `app.openapi()['paths']` checks, and live Uvicorn route checks pass | ✓ VERIFIED | `pytest tests -v` (`54 passed`), `app.openapi()['paths']` lists all 4 `/api/v1/predict/*` routes, and live Uvicorn (`127.0.0.1:8016`) served all 4 endpoints with HTTP `200`. |
| 19 | Frontend TypeScript contracts and API client call `/api/v1/predict/physics`, `/range`, `/ml`, and `/models` cleanly without fake local calculation fallbacks on API errors | ✓ VERIFIED | Inspected [predict.ts](file:///d:/S4F-Project/frontend/src/types/predict.ts) and [predictApi.ts](file:///d:/S4F-Project/frontend/src/lib/predictApi.ts) (reuses `getApiBaseUrl`/`ApiError` from `vehiclesApi.ts`, throws `ApiError` on network/HTTP failures); `npm run typecheck` exited `0`. |
| 20 | Responsive Energy & Range Estimator UI at `/estimate` supports selecting any global EV across 8 categories, toggling Physics vs Empirical ML, single-leg vs round-trip, trip/weather/road/load/HVAC inputs, and optional usable battery override | ✓ VERIFIED | Inspected [EnergyEstimatorView.tsx](file:///d:/S4F-Project/frontend/src/components/predict/EnergyEstimatorView.tsx) and `<Suspense>`-wrapped [page.tsx](file:///d:/S4F-Project/frontend/src/app/estimate/page.tsx); verified in `frontend/tests/energy-estimator.test.tsx` (`6/6` passed) and `npm run build`. |
| 21 | Estimator UI visibly separates `"estimated — physics_model"` vs `"estimated — ml_model"`, renders category-gap Physics fallback disclosures, displays factor breakdown + null-spec assumptions + ML real validation metrics/license/`dataset_origin`/`covered_profiles`, and blocks/discloses missing battery capacity honestly | ✓ VERIFIED | Verified in [EnergyEstimatorView.tsx](file:///d:/S4F-Project/frontend/src/components/predict/EnergyEstimatorView.tsx#L502-L1695) and DOM assertions in `tests/energy-estimator.test.tsx` (tests 2–6: null-spec assumptions, round-trip + low-battery warning, `Battery Capacity Unknown`, `Authentic VED` vs `Synthetic Test Fixture`, uncovered car & `two_wheeler` Physics fallback, HTTP 503 `role="alert"` Retry). |
| 22 | Navbar `"Energy Estimator"` link and Home Energy Estimator CTA route directly to `/estimate` while preserving strict `"VoltPath"` branding and `VoltPath_Neon_Emblem.png` SHA-256 integrity | ✓ VERIFIED | Inspected [Navbar.tsx](file:///d:/S4F-Project/frontend/src/components/Navbar.tsx#L11) (`href: "/estimate"`) and [page.tsx](file:///d:/S4F-Project/frontend/src/app/page.tsx#L39) (`href: "/estimate"`); verified `tests/branding.test.tsx` (`3/3`), `tests/energy-estimator.test.tsx`, identical emblem SHA-256 `0E76D19F...` (`1,080,234` bytes), and `0` `"VoltPath AI"` hits. |
| 23 | Full frontend Vitest suite, `tsc --noEmit`, `next build`, logo/branding integrity check, and live dual-server Uvicorn + Next.js verification pass | ✓ VERIFIED | `npm run test` (`4/4` files, `19/19` tests passed), `npm run typecheck` (`0`), `npm run build` (`0`, `7/7` static pages), logo hash match, `0` `"VoltPath AI"` hits, and live dual-server check (`HOME_STATUS=200`, `ESTIMATE_STATUS=200`, `ESTIMATE_HAS_TITLE=True`, `ESTIMATE_HAS_VOLTPATH_AI=False`). |

---

### Artifacts (3-Level Verification: Exists, Substantive, Wired)

| Path | Exists | Substantive | Wired | Notes |
|------|--------|-------------|-------|-------|
| `backend/app/schemas/predict.py` | ✓ | ✓ | ✓ | Pydantic v2 request/response schemas for `/physics`, `/range`, `/ml`, `/models` |
| `backend/app/services/__init__.py` | ✓ | ✓ | ✓ | Exports `CATEGORY_PHYSICS_BASELINES`, `calculate_physics_energy`, `estimate_battery_and_range`, `get_active_ml_model`, `predict_energy_ml` |
| `backend/app/services/energy_physics.py` | ✓ | ✓ | ✓ | Deterministic 7-component physics model for all 8 categories; consumed by `predict.py`, `battery_estimator.py`, `ml_predictor.py` |
| `backend/app/services/battery_estimator.py` | ✓ | ✓ | ✓ | Single-leg/round-trip estimator supporting `physics` & `ml_empirical` modes and honest missing-capacity handling |
| `backend/app/services/ml_predictor.py` | ✓ | ✓ | ✓ | Active `MLModel` loader, `covered_categories` + `covered_profiles` applicability gate, un-clamped finite/positive check, Physics fallback |
| `backend/app/api/v1/predict.py` | ✓ | ✓ | ✓ | Exposes `POST /physics`, `POST /range`, `POST /ml`, `GET /models` |
| `backend/app/main.py` | ✓ | ✓ | ✓ | Mounts `predict_router` at `/api/v1/predict` |
| `backend/requirements.txt` | ✓ | ✓ | ✓ | Declares `numpy`, `pandas`, `scikit-learn`, `joblib`, `openpyxl` installed in `backend/.venv` |
| `backend/app/models/ml_model.py` | ✓ | ✓ | ✓ | `MLModel` ORM table (`ml_models`) with unique `version`, JSON metrics, `sa.false()` default |
| `backend/app/models/__init__.py` | ✓ | ✓ | ✓ | Exports `MLModel` onto `Base.metadata` |
| `backend/alembic/versions/0002_add_ml_models_table.py` | ✓ | ✓ | ✓ | Revision `0002` (down_revision `0001`) creating/dropping `ml_models` cleanly on SQLite & PostgreSQL |
| `backend/ml/__init__.py` | ✓ | ✓ | ✓ | Lazy PEP 562 package exports avoiding `-m` `runpy` warnings |
| `backend/ml/train_ved_energy_model.py` | ✓ | ✓ | ✓ | `gsoh/VED` `.xlsx`/`.csv` ingestion, pure-EV default, `GroupShuffleSplit`, `.joblib` + metadata export, `allow_fixture_for_test=False` guard |
| `backend/ml/README.md` | ✓ | ✓ | ✓ | VED acquisition, Apache 2.0 vs eVED Bitbucket/OSM/Google Maps ToS guide, PowerShell training CLI |
| `backend/tests/fixtures/ved_sample_static.csv` | ✓ | ✓ | ✓ | VED-header static fixture (`EV`, `PHEV`, `ICE` rows) used by ML tests |
| `backend/tests/fixtures/ved_sample_trips.csv` | ✓ | ✓ | ✓ | VED-header dynamic telemetry fixture (18 EV trips + PHEV/ICE controls) used by ML tests |
| `backend/tests/test_physics_and_range.py` | ✓ | ✓ | ✓ | 5 passing unit & FastAPI integration tests |
| `backend/tests/test_migrations_and_models.py` | ✓ | ✓ | ✓ | 5 passing Alembic `0001 <-> 0002` & PostgreSQL DDL tests |
| `backend/tests/test_ml_pipeline.py` | ✓ | ✓ | ✓ | 7 passing VED XLSX/CSV, `GroupShuffleSplit`, and production-guard tests |
| `backend/tests/test_ml_predict_api.py` | ✓ | ✓ | ✓ | 5 passing ML API, `covered_profiles`, 7-category fallback, and no-floor tests |
| `frontend/src/types/predict.ts` | ✓ | ✓ | ✓ | TypeScript contracts matching `/api/v1/predict/*` schemas |
| `frontend/src/lib/predictApi.ts` | ✓ | ✓ | ✓ | Typed fetch helpers reusing `getApiBaseUrl` & `ApiError` with zero fake fallbacks |
| `frontend/src/components/predict/EnergyEstimatorView.tsx` | ✓ | ✓ | ✓ | Responsive Estimator UI with mode toggles, ML transparency panel, fallbacks, leg cards, factor table, `EnergyEstimatorRouteClient` |
| `frontend/src/app/estimate/page.tsx` | ✓ | ✓ | ✓ | App Router `/estimate` page wrapped in `<Suspense>` |
| `frontend/src/components/Navbar.tsx` | ✓ | ✓ | ✓ | Routes `"Energy Estimator"` to `/estimate` with active state & strict `VoltPath` branding |
| `frontend/src/app/page.tsx` | ✓ | ✓ | ✓ | Home `"energy-estimator"` pillar CTA links directly to `/estimate` |
| `frontend/tests/energy-estimator.test.tsx` | ✓ | ✓ | ✓ | 6 passing Vitest + React Testing Library DOM tests |

---

### Key Links (Wiring)

| From | To | Via | Status |
|------|----|-----|--------|
| `backend/app/main.py` | `backend/app/api/v1/predict.py` | `application.include_router(predict_router, prefix="/api/v1/predict", tags=["predict"])` | ✓ WIRED |
| `backend/app/api/v1/predict.py` | `backend/app/services/energy_physics.py` | `POST /api/v1/predict/physics` calling `calculate_physics_energy` | ✓ WIRED |
| `backend/app/api/v1/predict.py` | `backend/app/services/battery_estimator.py` | `POST /api/v1/predict/range` calling `estimate_battery_and_range(vehicle, payload, db=db)` | ✓ WIRED |
| `backend/app/api/v1/predict.py` | `backend/app/services/ml_predictor.py` | `POST /api/v1/predict/ml` calling `predict_energy_ml(db, vehicle, payload)` | ✓ WIRED |
| `backend/app/api/v1/predict.py` | `backend/app/models/ml_model.py` | `GET /api/v1/predict/models` querying `MLModel` ordered by active/`trained_at` | ✓ WIRED |
| `backend/app/services/ml_predictor.py` | `backend/app/services/energy_physics.py` | `_build_physics_fallback` invoking `calculate_physics_energy` | ✓ WIRED |
| `backend/app/services/battery_estimator.py` | `backend/app/services/energy_physics.py` & `ml_predictor.py` | Per-leg physics or empirical ML dispatch with symmetric fallback | ✓ WIRED |
| `backend/ml/train_ved_energy_model.py` | `backend/app/models/ml_model.py` | `register_ml_model_in_db` persisting held-out metrics & disclosures (with `allow_fixture_for_test=False` guard) | ✓ WIRED |
| `frontend/src/components/predict/EnergyEstimatorView.tsx` | `frontend/src/lib/predictApi.ts` & `vehiclesApi.ts` | `fetchVehicles`, `fetchMlModels`, `predictBatteryAndRange`, `predictMlEnergy` | ✓ WIRED |
| `frontend/src/components/Navbar.tsx` & `app/page.tsx` | `frontend/src/app/estimate/page.tsx` | `<Link href="/estimate">` in Navbar & Home Energy Estimator CTA | ✓ WIRED |

---

## Requirements & ADR Coverage

| Requirement / ADR | Milestone | Status | Evidence |
|-------------------|-----------|--------|----------|
| **REQ-05** (Strict separation of Physics vs Empirical ML) | 3A / 3B | ✓ SATISFIED | Distinct `/physics` and `/ml` endpoints, `"estimated — physics_model"` vs `"estimated — ml_model"` provenance labels, and separated UI mode toggles & pills |
| **REQ-06** (Real-world ML training/validation only; store real MAE/RMSE/$R^2$, sample count, license) | 3B | ✓ SATISFIED | `gsoh/VED` pipeline uses `GroupShuffleSplit`, computes real held-out metrics, enforces `allow_fixture_for_test=False` guard, and stores metrics/license in `ml_models` |
| **REQ-07** (Explicit category/profile gap disclosure & Physics fallback) | 3B | ✓ SATISFIED | `_check_model_applicability` gates on both `covered_categories` and `covered_profiles`; uncovered cars & all 7 non-car categories fall back to Physics with explicit UI & API disclosures |
| **REQ-08** (Trip inputs -> `kWh`, `Wh/km`, method, limitations notice, factor breakdown) | 3A / 3B | ✓ SATISFIED | `PhysicsPredictRequest`, `MLPredictRequest`, `RangePredictRequest` accept all 8 trip/road/weather/load/HVAC fields and return full breakdowns or honest ML non-decomposition notice |
| **REQ-09** (Battery `%` consumed, remaining SoC `%`, remaining km, low-battery warnings, missing-capacity handling) | 3A | ✓ SATISFIED | `battery_estimator.py` handles verified usable kWh, 0.92x gross derivation with disclosure, user override, and honest `unavailable_missing_capacity` block |
| **REQ-10** (Single-leg and round-trip battery/range calculations) | 3A | ✓ SATISFIED | `round_trip=True` swaps outbound/return elevation gain and loss and aggregates leg telemetry & factor breakdowns |
| **ADR-003** (Physics vs Real-Data ML separation) | 3A / 3B | ✓ SATISFIED | Verified end-to-end across services, schemas, ML pipeline, API endpoints, and `/estimate` UI |
| **ADR-004** (VED vs eVED dataset licensing caution) | 3B | ✓ SATISFIED | Explicitly codified in `VED_DATASET_LICENSE`, `MLModel.training_dataset_license`, and `backend/ml/README.md` |
| **XC-01** (Strict `"VoltPath"` brand; logo untouched & copied unchanged) | 1A–3B | ✓ SATISFIED | Identical SHA-256 `0E76D19F...` & `1,080,234` bytes on root and `frontend/public/VoltPath_Neon_Emblem.png`; `0` `"VoltPath AI"` strings |
| **XC-02** (SQLAlchemy ORM + Alembic SQLite/PostgreSQL portability) | 1B / 3B | ✓ SATISFIED | `0002` migration uses `sa.false()` (`BOOLEAN DEFAULT false NOT NULL`), zero `DEFAULT 0/1`, `alembic check` clean |
| **XC-03** (License compliance for VED vs eVED) | 3B | ✓ SATISFIED | Distinct `gsoh/VED` Apache 2.0 vs `zhangsl2013/eVED` Bitbucket/OSM ODbL/Google Maps API ToS terms documented and persisted |

---

## Empirical Command Outputs

### 1. Backend `pytest tests -v` (`backend/`)
```text
============================= test session starts =============================
platform win32 -- Python 3.14.2, pytest-8.4.2, pluggy-1.7.0 -- D:\S4F-Project\backend\.venv\Scripts\python.exe
cachedir: .pytest_cache
rootdir: D:\S4F-Project\backend
configfile: pyproject.toml
plugins: anyio-4.16.0
collecting ... collected 54 items
...
======================= 54 passed, 2 warnings in 11.34s =======================
```

### 2. Alembic, DB State, ML Dependencies, CLI & OpenAPI Inspection (`backend/`)
```text
# .\.venv\Scripts\python.exe -m alembic current
0002 (head)

# .\.venv\Scripts\python.exe -m alembic check
No new upgrade operations detected.

# Python deps, voltpath.db, OpenAPI paths
DEPS: 2.5.5 3.1.2 1.9.1 1.6.0 3.1.5
DB: {'alembic_version': '0002', 'vehicles': 17, 'ml_models': 0}
PREDICT_PATHS: ['/api/v1/predict/ml', '/api/v1/predict/models', '/api/v1/predict/physics', '/api/v1/predict/range']

# .\.venv\Scripts\python.exe -m ml.train_ved_energy_model --help
usage: python.exe -m ml.train_ved_energy_model [-h]
                                               --dynamic-csv DYNAMIC_CSV [DYNAMIC_CSV ...]
                                               --static-file STATIC_FILE
                                               [--dataset-origin {authentic_ved,synthetic_test_fixture}]
                                               [--include-phev]
                                               [--version VERSION]
                                               [--output-dir OUTPUT_DIR]
                                               [--register-db]
(exit code 0)
```

### 3. Frontend `test`, `build`, and `typecheck` (`frontend/`)
- `npm run test` (`BypassSandbox: true` required on Windows host because sandbox blocks `fs.realpathSync.native` on `vitest/dist/spy.js` with `EPERM`):
```text
 RUN  v2.1.9 D:/S4F-Project/frontend

 ✓ tests/branding.test.tsx (3 tests) 120ms
 ✓ tests/vehicle-detail-compare.test.tsx (5 tests) 308ms
 ✓ tests/energy-estimator.test.tsx (6 tests) 642ms
 ✓ tests/vehicle-explorer.test.tsx (5 tests) 680ms

 Test Files  4 passed (4)
      Tests  19 passed (19)
```
- `npm run build` (`BypassSandbox: true` required on Windows host for Next.js SWC `canonicalize`):
```text
   ▲ Next.js 15.5.29
   Creating an optimized production build ...
 ✓ Compiled successfully in 955ms
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (0/7) ...
   Generating static pages (7/7)
   Finalizing page optimization ...
   Collecting build traces ...

Route (app)                                 Size  First Load JS
┌ ○ /                                      162 B         106 kB
├ ○ /_not-found                            991 B         104 kB
├ ○ /estimate                            13.4 kB         120 kB
├ ○ /vehicles                             5.4 kB         115 kB
├ ƒ /vehicles/[id]                         166 B         114 kB
└ ○ /vehicles/compare                    3.49 kB         117 kB
```
- `npm run typecheck`:
```text
> voltpath-frontend@0.1.0 typecheck
> tsc --noEmit
(exit code 0)
```

### 4. Emblem Size, SHA-256 & `"VoltPath AI"` Scan
```text
D:\S4F-Project\VoltPath_Neon_Emblem.png                 1080234
D:\S4F-Project\frontend\public\VoltPath_Neon_Emblem.png 1080234

Path : D:\S4F-Project\VoltPath_Neon_Emblem.png
Hash : 0E76D19F946EA2CBBE87845B189EAD4D3E39F71A11BA150C1179614A507F0198

Path : D:\S4F-Project\frontend\public\VoltPath_Neon_Emblem.png
Hash : 0E76D19F946EA2CBBE87845B189EAD4D3E39F71A11BA150C1179614A507F0198

ZERO_VOLTPATH_AI_HITS
```

### 5. Live Dual-Server Check (`uvicorn` `127.0.0.1:8016` + `next start` `127.0.0.1:3098`)
```text
HOME_STATUS=200
ESTIMATE_STATUS=200
ESTIMATE_HAS_TITLE=True
ESTIMATE_HAS_VOLTPATH_AI=False
MODELS_TOTAL=0 ACTIVE=False
PHYSICS_PROVENANCE=estimated — physics_model KWH=1.5232
RANGE_RT_LEGS=2 TOTAL_KM=100.0 PROVENANCE=estimated — physics_model
ML_FALLBACK=True METHOD=physics PROVENANCE=estimated — physics_model
```

---

## Anti-Patterns Found

- **0 Blocker anti-patterns** across Phase 3 backend and frontend files.
- `Select-String -Pattern "TODO|FIXME|XXX|HACK|PLACEHOLDER|coming soon"` across Phase 3 backend (`app/schemas/predict.py`, `app/api/v1/predict.py`, `app/models/ml_model.py`, `app/services/*`, `ml/*`) and frontend (`src/types/predict.ts`, `src/lib/predictApi.ts`, `src/components/predict/*`, `src/app/estimate/page.tsx`) files returned **0 matches** (`ZERO_ANTIPATTERN_STUBS`).
- `Select-String -Pattern "return null|return \{\}|return \[\]|console\.log|NotImplementedError"` across the same Phase 3 files returned **0 matches**.
- `Select-String -Pattern "50\.0|clamp|floor"` across `backend/app/services` and `backend/ml` confirmed **0** `50 Wh/km` clamping floors in ML inference (`battery_estimator.py:376` only clamps remaining SoC `>= 0.0` while reporting `insufficient_battery = True`).

---

## Human Verification Needed (Optional Visual Polish)

### 1. Browser Visual Inspection of `/estimate`
- **Test:** Start backend (`uvicorn app.main:app --reload`) and frontend (`npm run dev`), visit `/estimate`, toggle Physics vs Empirical ML modes across passenger cars and non-car categories (e.g., two-wheeler, bus), toggle Round-Trip, test a missing-battery EV, and inspect desktop/mobile layout.
- **Expected:** Clean responsive two-column layout, distinct provenance pill styling (`estimated — physics_model` vs `estimated — ml_model`), readable Physics Factor Breakdown bars/table, and crisp fallback/missing-capacity alert contrast.
- **Why human:** Programmatic HTTP, `tsc`, Next.js build, and jsdom DOM tests verify logic, contracts, and rendered text; visual polish across physical viewports requires human eye review.

---

## Verdict

**PASS** — All **23/23** Phase 3 must-haves across Milestones 3A and 3B are empirically verified with zero gaps and zero regressions. Ready to proceed to Phase 4.
