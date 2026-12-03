---
phase: 3
plan: 04
completed_at: 2026-12-03T22:27:45+05:30
---

# Summary: Plan 3.04 — Milestone 3B: Empirical ML Prediction API (`/ml`, `/models`) & Category Gap Disclosure

## Results
- 3/3 tasks completed
- All `<verify>` checks (`ML_SERVICE_OK`, `ALL_PREDICT_ROUTES_OK`, full backend `pytest tests -v` with `54 passed, 2 warnings in 11.27s`, and live Uvicorn smoke check `LIVE_PREDICT_API_OK`) passed
- Production `backend/voltpath.db` verified clean (`ml_models` row count: `0`; fixture-trained models confined strictly to isolated `tmp_path` test DBs)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Extend `backend/app/schemas/predict.py`, implement `backend/app/services/ml_predictor.py` with strict `covered_categories` + `covered_profiles` applicability gate & Physics fallback, update `battery_estimator.py` for `prediction_mode`, and export services in `__init__.py` | uncommitted (per parent instructions) | ✅ |
| 2 | Mount `POST /api/v1/predict/ml` and `GET /api/v1/predict/models` endpoints in `backend/app/api/v1/predict.py` and pass `db=db` to `estimate_battery_and_range` in `POST /api/v1/predict/range` | uncommitted (per parent instructions) | ✅ |
| 3 | Add integration tests in `backend/tests/test_ml_predict_api.py`, run full `pytest tests -v`, and execute live Uvicorn verification against all 4 `/api/v1/predict/*` endpoints | uncommitted (per parent instructions) | ✅ |

## Deviations Applied
- [Rule 1 - Schema Consistency] Updated `LegEnergySummary.factor_breakdown` to `EnergyFactorBreakdown | None = None` alongside `RangePredictResponse.factor_breakdown: EnergyFactorBreakdown | None = None` in `backend/app/schemas/predict.py` so `ml_empirical` legs do not fabricate physics breakdowns when `ml_used=True`.
- Git staging/commit steps skipped per explicit parent invocation instructions (`Do NOT run git add, git commit, or git push`).

## Files Changed
- `backend/app/schemas/predict.py` — Added `MLModelResponse`, `MLModelListResponse`, `MLPredictRequest`, and `MLPredictResponse`; added `prediction_mode: CalculationMethod = "physics"` to `RangePredictRequest`; updated `LegEnergySummary.factor_breakdown` and `RangePredictResponse.factor_breakdown` to `EnergyFactorBreakdown | None = None` and added `fallback_triggered`, `fallback_reason`, and `model_version` to `RangePredictResponse`.
- `backend/app/services/ml_predictor.py` — Implemented `_load_joblib_model`, `get_active_ml_model`, `_check_model_applicability` (strictly requiring both `vehicle.category in covered_categories` and exact `covered_profiles` match on `powertrain == "pure_ev"`, `make`, `model`, and `model_year_range`/`model_years`), finite positive (`math.isfinite(wh_per_km) and wh_per_km > 0`) output validation without any arbitrary 50 Wh/km clamping floor, and deterministic Physics fallback via `calculate_physics_energy`.
- `backend/app/services/battery_estimator.py` — Extended `estimate_battery_and_range(vehicle, payload, db=None)` to support `prediction_mode="ml_empirical"` per leg (setting `factor_breakdown=None` when `ml_used=True`, falling back cleanly to Physics when `db is None` or outside ML coverage, and preserving single-leg and round-trip behavior).
- `backend/app/services/__init__.py` — Exported `get_active_ml_model` and `predict_energy_ml`.
- `backend/app/api/v1/predict.py` — Mounted `POST /ml` and `GET /models` (with `active_only` filter and honest empty-state / policy `disclosure_notice`), and passed `db=db` to `estimate_battery_and_range` in `POST /range`.
- `backend/tests/test_ml_predict_api.py` — Added 5 integration tests covering empty-registry fallback, registered synthetic-fixture VED model metadata/licenses on `/models`, ML inference on `2013 Nissan Leaf` (and fallback on `2024`/unknown year Leaf), fallback on uncovered global `car` profiles (`Tata Motors Nexon.ev`, `Hyundai IONIQ 5`, `Tesla Model 3`), fallback across all 7 non-car categories (`two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`), `/predict/range` in `ml_empirical` mode, sub-50 Wh/km un-clamped prediction + invalid (`0`, negative, `NaN`, `Inf`) / missing-artifact / non-pure-EV fallback, and 404/422 error handling.
- `.gsd/phases/03-energy-ml/04-SUMMARY.md` — Recorded execution results and verification evidence.

## Verification
- Task 1 `<verify>`: `Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.services import predict_energy_ml, get_active_ml_model, estimate_battery_and_range; from app.schemas.predict import MLPredictResponse, MLModelListResponse; print('ML_SERVICE_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }` -> ✅ Passed (`ML_SERVICE_OK`, exit `0`).
- Task 2 `<verify>`: `Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); assert {'/api/v1/predict/physics', '/api/v1/predict/range', '/api/v1/predict/ml', '/api/v1/predict/models'}.issubset(paths), paths; assert 'VoltPath AI' not in json.dumps(schema); print('ALL_PREDICT_ROUTES_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }` -> ✅ Passed (`ALL_PREDICT_ROUTES_OK`, exit `0`).
- Task 3 `<verify>`: `Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ... Start-Process ... uvicorn ... Invoke-RestMethod ... } finally { Pop-Location }` -> ✅ Passed (`54 passed, 2 warnings in 11.27s`, live Uvicorn check `LIVE_PREDICT_API_OK`, exit `0`).
- Production DB cleanliness check (`backend/voltpath.db`): ✅ Verified `vehicles: 17`, `ml_models: 0`.
