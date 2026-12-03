---
phase: 3
plan: 04
wave: 4
depends_on: ["01", "03"]
files_modified:
  - backend/app/schemas/predict.py
  - backend/app/services/ml_predictor.py
  - backend/app/services/battery_estimator.py
  - backend/app/services/__init__.py
  - backend/app/api/v1/predict.py
  - backend/tests/test_ml_predict_api.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "GET /api/v1/predict/models returns registered ml_models ordered by active/trained_at with real validation metrics, dataset license, covered categories, and limitations disclosures (plus honest empty-state notice when none registered)"
    - "POST /api/v1/predict/ml uses the active real-data ML model ONLY when BOTH vehicle.category AND the specific vehicle/powertrain profile are covered by the model's verified empirical scope (e.g., 2013 Nissan Leaf pure-EV scope for VED) and returns 'estimated — ml_model' with dataset_origin, split metadata, and real validation metrics"
    - "For any unsupported category OR any vehicle profile outside the active model's covered_profiles (including non-VED global cars like Tata Nexon.ev or IONIQ 5) OR when no active ML model is registered OR if model output is non-finite/non-positive, POST /api/v1/predict/ml strictly falls back to the Physics-Based Calculator ('estimated — physics_model', fallback_triggered=True) with explicit disclosure"
    - "POST /api/v1/predict/range supports optional prediction_mode ('physics' vs 'ml_empirical') with consistent fallback & disclosure guarantees"
    - "All pytest ML API integration tests, app.openapi()['paths'] checks, and live Uvicorn route checks pass"
  artifacts:
    - path: "backend/app/schemas/predict.py"
      provides: "ML prediction, model registry listing, and disclosure response schemas"
    - path: "backend/app/services/ml_predictor.py"
      provides: "Active MLModel loader, category + vehicle/profile applicability gate, joblib inference, and Physics fallback orchestrator"
    - path: "backend/app/services/battery_estimator.py"
      provides: "Range estimation supporting both physics and ml_empirical modes with explicit fallback metadata"
    - path: "backend/app/api/v1/predict.py"
      provides: "FastAPI router exposing /physics, /range, /ml, and /models"
    - path: "backend/tests/test_ml_predict_api.py"
      provides: "Integration tests for /predict/ml, /predict/models, and /predict/range (ml_empirical) covering covered profiles, uncovered car profiles, all 7 non-car categories, and missing-model fallback"
  key_links:
    - from: "backend/app/api/v1/predict.py"
      to: "backend/app/services/ml_predictor.py"
      via: "POST /api/v1/predict/ml invoking predict_energy_ml"
    - from: "backend/app/services/ml_predictor.py"
      to: "backend/app/models/ml_model.py"
      via: "Querying active MLModel record and verifying vehicle.category and vehicle profile match covered scope"
    - from: "backend/app/services/ml_predictor.py"
      to: "backend/app/services/energy_physics.py"
      via: "Deterministic fallback to calculate_physics_energy when category/profile unsupported, model unavailable, or output invalid"
    - from: "backend/app/api/v1/predict.py"
      to: "backend/app/models/ml_model.py"
      via: "GET /api/v1/predict/models querying ml_models metadata and real metrics"
---

# Plan 3.04: Milestone 3B — Empirical ML Prediction API (`/ml`, `/models`) & Category Gap Disclosure

## Objective
Expose `POST /api/v1/predict/ml` and `GET /api/v1/predict/models` (and optional `prediction_mode` on `/api/v1/predict/range`), strictly enforcing VoltPath's ML integrity policy: only predict via `estimated — ml_model` when both vehicle category and specific vehicle/powertrain profile are covered by verified empirical telemetry (e.g., 2013 Nissan Leaf pure-EV scope for VED), and transparently fall back to the Physics-Based Energy Calculator (`estimated — physics_model`) with explicit disclosures for uncovered profiles, unsupported categories, or when no active ML artifact is registered.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/schemas/predict.py
- backend/app/services/energy_physics.py
- backend/app/services/battery_estimator.py
- backend/app/models/ml_model.py
- backend/ml/train_ved_energy_model.py
- backend/app/api/v1/predict.py

## Tasks

<task type="auto">
  <name>Extend predict schemas and implement ML predictor service with strict category coverage gate and Physics fallback</name>
  <files>
    backend/app/schemas/predict.py
    backend/app/services/ml_predictor.py
    backend/app/services/battery_estimator.py
    backend/app/services/__init__.py
  </files>
  <action>
    Implement `ml_predictor.py` and extend the prediction schemas and battery estimator to cleanly distinguish `estimated — ml_model` from `estimated — physics_model` fallbacks.

    Steps:
    1. Extend `backend/app/schemas/predict.py`:
       - Add `MLModelResponse` (`ConfigDict(from_attributes=True)`): `id`, `version`, `algorithm`, `training_dataset_name`, `training_dataset_license`, `covered_categories`, `real_validation_metrics`, `limitations_disclosure`, `is_active`, `trained_at`.
       - Add `MLModelListResponse`: `models: list[MLModelResponse]`, `active_model: MLModelResponse | None`, `total: int`, `disclosure_notice: str`.
       - Add `MLPredictRequest(PhysicsPredictRequest)`.
       - Add `MLPredictResponse`:
         - `vehicle_id`, `vehicle_label`, `vehicle_category`
         - `requested_mode: Literal["ml_empirical"] = "ml_empirical"`
         - `calculation_method: CalculationMethod` (`"ml_empirical"` when ML used, `"physics"` when fallback triggered)
         - `provenance_label: str` (`"estimated — ml_model"` vs `"estimated — physics_model"`)
         - `ml_used: bool`, `fallback_triggered: bool`, `fallback_reason: str | None`
         - `predicted_kwh: float`, `wh_per_km: float`, `trip_duration_hours: float`
         - `model_info: MLModelResponse | None`
         - `coverage_disclosure: str`
         - `limitations_notice: str`
         - `physics_factor_breakdown: EnergyFactorBreakdown | None`
         - `assumptions_used: list[SpecAssumption]`
       - Update `RangePredictRequest` to add `prediction_mode: CalculationMethod = "physics"` and update `RangePredictResponse` to set `factor_breakdown: EnergyFactorBreakdown | None = None` (populated in physics mode or fallback, `None` when `ml_used=True`) plus `fallback_triggered: bool = False`, `fallback_reason: str | None = None`, `model_version: str | None = None`.
    2. Create `backend/app/services/ml_predictor.py`:
       - Implement safe artifact loader `_load_joblib_model(artifact_path: str)` resolving relative or absolute `.joblib` paths cleanly and returning `None` if missing on disk.
       - Implement `get_active_ml_model(db: Session) -> MLModel | None` querying `MLModel` where `is_active.is_(True)` ordered by `trained_at.desc(), id.desc()`.
       - Implement `predict_energy_ml(db: Session, vehicle: Vehicle, payload: MLPredictRequest) -> MLPredictResponse`:
         - **Case 1 (No active `MLModel` or artifact missing on disk)**: run `calculate_physics_energy(vehicle, payload)` and return `ml_used=False`, `fallback_triggered=True`, `calculation_method="physics"`, `provenance_label="estimated — physics_model"`, explicit `fallback_reason` & `coverage_disclosure` noting no active empirical ML model is registered, `physics_factor_breakdown=phys.factor_breakdown`, `assumptions_used=phys.assumptions_used`.
         - **Case 2 (`vehicle.category not in active_model.covered_categories` OR vehicle profile not covered by `real_validation_metrics["covered_profiles"]`)**: NEVER apply a narrow 3-car 2013 Nissan Leaf VED model to unsupported categories (`two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) OR to uncovered global `car` profiles (e.g., Tata Nexon.ev, Hyundai IONIQ 5, Tesla Model 3) unless `covered_profiles` explicitly covers that make/model/profile! Run `calculate_physics_energy(vehicle, payload)` and return `ml_used=False`, `fallback_triggered=True`, `calculation_method="physics"`, `provenance_label="estimated — physics_model"`, `model_info=MLModelResponse.model_validate(active_model)`, `physics_factor_breakdown=phys.factor_breakdown`, `assumptions_used=phys.assumptions_used`, and explicit `fallback_reason` & `coverage_disclosure`.
         - **Case 3 (Covered category & vehicle profile AND valid `.joblib` artifact)**:
           - Resolve `curb_weight_kg` (`curb_weight_override_kg -> vehicle.curb_weight_kg -> CATEGORY_PHYSICS_BASELINES[vehicle.category].curb_weight_kg` with `SpecAssumption` if `None`), compute `hvac_kw` consistently with cabin AC toggle & ambient temp, build single-row `pandas.DataFrame` with `FEATURE_COLUMNS = ["distance_km", "avg_speed_kmh", "curb_weight_kg", "ambient_temp_c", "hvac_kw"]`, predict `wh_per_km`, and validate `math.isfinite(wh_per_km) and wh_per_km > 0` (NO arbitrary `50 Wh/km` clamping floor! If non-finite or `<= 0`, fall back cleanly to Physics with explicit disclosure). Derive `predicted_kwh = round(wh_per_km * payload.distance_km / 1000.0, 4)`, and return `ml_used=True`, `fallback_triggered=False`, `calculation_method="ml_empirical"`, `provenance_label="estimated — ml_model"`, `model_info`, `coverage_disclosure`, and `active_model.limitations_disclosure`.
    3. Update `backend/app/services/battery_estimator.py` (`estimate_battery_and_range(vehicle, payload, db: Session | None = None)`) so `prediction_mode == "ml_empirical"` uses `predict_energy_ml` per leg when `db is not None` (falling back cleanly to Physics with disclosure if `db is None`), sets `factor_breakdown=None` when `ml_used=True` (or physics breakdown on fallback), and populates `fallback_triggered`, `fallback_reason`, `model_version`, and `provenance_label` accurately while preserving single-leg & round-trip behavior.
    4. Export `predict_energy_ml` and `get_active_ml_model` in `backend/app/services/__init__.py`.

    AVOID: Silently predicting `two_wheeler` / `bus` / `truck` energy with a car-trained VED `.joblib` model; AVOID inventing fake ML metrics when no model is registered; AVOID breaking existing `estimate_battery_and_range(vehicle, payload)` calls with `db=None`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.services import predict_energy_ml, get_active_ml_model, estimate_battery_and_range; from app.schemas.predict import MLPredictResponse, MLModelListResponse; print('ML_SERVICE_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `ml_predictor.py`, extended `predict.py` schemas, and updated `battery_estimator.py` import cleanly and enforce strict category coverage & physics fallback.
  </done>
</task>

<task type="auto">
  <name>Mount POST /api/v1/predict/ml and GET /api/v1/predict/models endpoints and wire prediction_mode in /range</name>
  <files>
    backend/app/api/v1/predict.py
  </files>
  <action>
    Update `backend/app/api/v1/predict.py` to expose the ML prediction and model registry endpoints and pass `db` to `/range`.

    Steps:
    1. Add `POST /ml` (`response_model=MLPredictResponse`, summary `"Predict trip energy consumption using real-data ML (with Physics fallback disclosure)"`):
       - Look up `Vehicle` via `_get_vehicle_or_404(db, payload.vehicle_id)`.
       - Return `predict_energy_ml(db, vehicle, payload)`.
    2. Add `GET /models` (`response_model=MLModelListResponse`, summary `"List real-data ML models, validation metrics, licenses, and coverage disclosures"`):
       - Accept `active_only: bool = Query(default=False)`.
       - Query `MLModel` ordered by `MLModel.is_active.desc(), MLModel.trained_at.desc(), MLModel.id.desc()`.
       - Identify `active_model` (if any), serialize via `MLModelResponse.model_validate`, and include a transparent `disclosure_notice` stating VoltPath's real-data-only ML policy and category coverage scope.
    3. Update `POST /range` handler to pass `db=db` to `estimate_battery_and_range(vehicle, payload, db=db)`.

    AVOID: Returning `500` when `ml_models` table is empty; return `200` with `total=0`, `active_model=None` on `/models` and `fallback_triggered=True` on `/ml`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); assert {'/api/v1/predict/physics', '/api/v1/predict/range', '/api/v1/predict/ml', '/api/v1/predict/models'}.issubset(paths), paths; assert 'VoltPath AI' not in json.dumps(schema); print('ALL_PREDICT_ROUTES_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All 4 Phase 3 endpoints (`/api/v1/predict/physics`, `/range`, `/ml`, `/models`) are verified in `app.openapi()['paths']` with zero `"VoltPath AI"` leakage.
  </done>
</task>

<task type="auto">
  <name>Write integration tests for /api/v1/predict/ml and /models, run full pytest suite and live Uvicorn check</name>
  <files>
    backend/tests/test_ml_predict_api.py
  </files>
  <action>
    Write thorough integration tests in `backend/tests/test_ml_predict_api.py` covering missing-model fallback, real-VED-trained model inference on cars, category-gap fallback across all 7 non-car categories, and `/models` registry output, then run full `pytest` and a live Uvicorn smoke check.

    Steps:
    1. Create `backend/tests/test_ml_predict_api.py` with an isolated `tmp_path` Alembic-migrated & seeded SQLite DB fixture (`seed_ev_catalog`).
    2. Test:
       - **Empty model registry fallback**:
         - `GET /api/v1/predict/models` -> `200`, `total == 0`, `active_model is None`, honest `disclosure_notice`.
         - `POST /api/v1/predict/ml` on a seeded `car` -> `200`, `ml_used is False`, `fallback_triggered is True`, `calculation_method == "physics"`, `provenance_label == "estimated — physics_model"`, `physics_factor_breakdown is not None`, clear `fallback_reason`.
       - **Trained synthetic-fixture model active in isolated `tmp_path` `ml_models`**:
         - Invoke `train_and_evaluate_ved_model(..., dataset_origin="synthetic_test_fixture")` using `tests/fixtures/ved_sample_static.csv` + `ved_sample_trips.csv` into `tmp_path` and register it via `register_ml_model_in_db(..., allow_fixture_for_test=True)`.
         - `GET /api/v1/predict/models` -> `200`, `total == 1`, `active_model.is_active is True`, `active_model.covered_categories == ["car"]`, `real_validation_metrics["dataset_origin"] == "synthetic_test_fixture"`, `vehicle_count`, `split_strategy`, and `Apache-2.0` + `eVED` license notes.
         - **Covered profile (`Nissan Leaf 2013` inserted in test DB)** -> `POST /api/v1/predict/ml` returns `200`, `ml_used is True`, `fallback_triggered is False`, `calculation_method == "ml_empirical"`, `provenance_label == "estimated — ml_model"`, `model_info` populated, finite positive `predicted_kwh` & `wh_per_km` (no artificial 50 Wh/km clamping).
         - **Uncovered `car` profile (e.g. seeded `Tata Nexon.ev`)** -> `POST /api/v1/predict/ml` returns `200`, `ml_used is False`, `fallback_triggered is True`, `calculation_method == "physics"`, `provenance_label == "estimated — physics_model"`, explicitly disclosing that the VED model's 2013 Nissan Leaf scope does not cover that vehicle profile!
         - **All 7 unsupported categories (`two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`)**: iterate over one seeded EV from every non-car category and call `POST /api/v1/predict/ml` -> EVERY single one returns `200`, `ml_used is False`, `fallback_triggered is True`, `calculation_method == "physics"`, `provenance_label == "estimated — physics_model"`, `physics_factor_breakdown is not None`, and explicit category name inside `fallback_reason` / `coverage_disclosure`.
         - `POST /api/v1/predict/range` with `prediction_mode="ml_empirical"` on BOTH the covered `Nissan Leaf 2013` (`calculation_method == "ml_empirical"`, `factor_breakdown is None`, `fallback_triggered is False`, valid SoC/range) AND an uncovered `two_wheeler` (`fallback_triggered is True`, `calculation_method == "physics"`, `factor_breakdown is not None`, honest battery/range calculation).
         - `POST /api/v1/predict/ml` with nonexistent `vehicle_id=999999` -> `404`; `"VoltPath AI"` never appears in responses.
    3. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.
    4. Start Uvicorn temporarily on `127.0.0.1:8014` against `backend/voltpath.db`, verify `GET /api/v1/predict/models`, `POST /api/v1/predict/physics`, `POST /api/v1/predict/range`, and `POST /api/v1/predict/ml` all return HTTP `200`, and stop the server cleanly in `finally`.

    AVOID: Seeding fixture-trained ML models into production `backend/voltpath.db`; keep fixture-trained models strictly inside `tmp_path` test DBs.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $proc = Start-Process -FilePath ".\.venv\Scripts\python.exe" -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8014" -PassThru -WindowStyle Hidden ; try { $ok = $false; for ($i=0; $i -lt 25; $i++) { Start-Sleep -Milliseconds 300; try { $vehs = Invoke-RestMethod -Uri "http://127.0.0.1:8014/api/v1/vehicles?limit=2" -TimeoutSec 2; if ($vehs.items.Count -ge 1) { $vid = $vehs.items[0].id; $models = Invoke-RestMethod -Uri "http://127.0.0.1:8014/api/v1/predict/models" -TimeoutSec 2; $body = (@{ vehicle_id = $vid; distance_km = 50; speed_kmh = 60 } | ConvertTo-Json); $phys = Invoke-RestMethod -Uri "http://127.0.0.1:8014/api/v1/predict/physics" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 2; $rng = Invoke-RestMethod -Uri "http://127.0.0.1:8014/api/v1/predict/range" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 2; $ml = Invoke-RestMethod -Uri "http://127.0.0.1:8014/api/v1/predict/ml" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 2; if ($phys.predicted_kwh -gt 0 -and $rng.predicted_kwh -gt 0 -and $ml.predicted_kwh -gt 0 -and $null -ne $models.disclosure_notice) { $ok = $true; break } } } catch {} }; if (-not $ok) { throw "Live /api/v1/predict verification failed" }; Write-Output "LIVE_PREDICT_API_OK" } finally { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force } } } finally { Pop-Location }
  </verify>
  <done>
    Full `pytest tests -v` passes with zero regressions and live Uvicorn serves all 4 `/api/v1/predict/*` endpoints cleanly.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `GET /api/v1/predict/models` returns real `ml_models` metadata, dataset license notes, real validation metrics, and honest empty-state disclosure
- [ ] `POST /api/v1/predict/ml` predicts `estimated — ml_model` for covered vehicle/powertrain profiles and falls back to `estimated — physics_model` with explicit disclosure for uncovered profiles, unsupported categories, or missing/invalid models
- [ ] `POST /api/v1/predict/range` supports `physics` and `ml_empirical` prediction modes with consistent disclosures
- [ ] Full backend `pytest tests -v` and live Uvicorn checks pass

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
