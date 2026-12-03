---
phase: 3
plan: 01
completed_at: 2026-12-03T21:59:30+05:30
---

# Summary: Plan 3.01 — Milestone 3A: Deterministic Physics Energy Calculator & Battery/Range Estimator

## Results
- 3/3 tasks completed
- All service import checks, OpenAPI route & VoltPath branding checks, and full backend pytest suite (`41 passed`) succeeded inside `backend/.venv`

## Tasks Completed
| Task | Description | Status |
|------|-------------|--------|
| 1 | Create prediction Pydantic v2 schemas, longitudinal physics energy calculator, and battery/range estimator services | ✅ |
| 2 | Implement `/api/v1/predict/physics` and `/api/v1/predict/range` endpoints and mount predict router in `backend/app/main.py` | ✅ |
| 3 | Write and run pytest unit and API integration tests (`backend/tests/test_physics_and_range.py`) | ✅ |

## Deviations Applied
None — executed as planned.

## Files Changed
- `backend/app/schemas/predict.py` — Added `RoadCondition`, `CalculationMethod`, `BatteryCapacitySource`, `PhysicsPredictRequest`, `RangePredictRequest`, `EnergyFactorBreakdown`, `SpecAssumption`, `PhysicsPredictResponse`, `LegEnergySummary`, and `RangePredictResponse`.
- `backend/app/services/energy_physics.py` — Implemented deterministic longitudinal vehicle dynamics (`CATEGORY_PHYSICS_BASELINES` for all 8 `VEHICLE_CATEGORIES`, air density, aerodynamic drag, rolling resistance with road-condition multipliers, grade climb/descent, drivetrain efficiency, regenerative braking cap, cold/hot ambient temperature overhead, cabin HVAC/aux load with 2W/3W non-enclosed cabin disclosure, and transparent `SpecAssumption` tracking without mutating DB records).
- `backend/app/services/battery_estimator.py` — Implemented `estimate_battery_and_range` supporting single-leg and round-trip (swapping outbound/return elevation gain and loss), strict usable-battery resolution (`user_override` -> `verified_usable_kwh` -> conservative 0.92x `derived_from_gross_kwh` -> honest `unavailable_missing_capacity` block), remaining SoC %, remaining range km, low-battery warnings, and insufficient-battery detection.
- `backend/app/services/__init__.py` — Exported `CATEGORY_PHYSICS_BASELINES`, `calculate_physics_energy`, and `estimate_battery_and_range`.
- `backend/app/api/v1/predict.py` — Exposed `POST /physics` and `POST /range` with `_get_vehicle_or_404` lookup.
- `backend/app/main.py` — Mounted `predict_router` at `/api/v1/predict` with `tags=["predict"]`.
- `backend/tests/test_physics_and_range.py` — Added 5 unit and FastAPI `TestClient` integration tests against an isolated Alembic-migrated, seeded SQLite DB verifying physics boundaries, null-spec baseline assumptions, battery capacity resolution modes, round-trip symmetry/elevation reversal, warnings, and 404/422 error cases.

## Verification
- Task 1 service & 8-category baseline import check (`.\.venv\Scripts\python.exe -c "..."`): `PHYSICS_SERVICES_OK` (exit code `0`)
- Task 2 OpenAPI paths & branding check (`/api/v1/predict/physics`, `/api/v1/predict/range`, no `VoltPath AI`): `PREDICT_3A_ROUTES_OK` (exit code `0`)
- Task 3 full backend test suite (`.\.venv\Scripts\python.exe -m pytest tests -v`): `41 passed, 2 warnings in 8.25s` (exit code `0`, including 5 new tests in `tests/test_physics_and_range.py` and 36 existing Phase 1–2 tests)
