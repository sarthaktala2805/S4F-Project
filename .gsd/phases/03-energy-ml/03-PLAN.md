---
phase: 3
plan: 03
wave: 3
depends_on: ["02"]
files_modified:
  - backend/ml/__init__.py
  - backend/ml/train_ved_energy_model.py
  - backend/ml/README.md
  - backend/tests/fixtures/ved_sample_static.csv
  - backend/tests/fixtures/ved_sample_trips.csv
  - backend/tests/test_ml_pipeline.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "backend/ml/train_ved_energy_model.py ingests authentic gsoh/VED static XLSX (VED_Static_Data_PHEV&EV.xlsx / VED_Static_Data_ICE&HEV.xlsx via openpyxl) + dynamic CSV telemetry, defaults strictly to pure EVs (EngineType == 'EV', 3 Nissan Leaf vehicles in VED) rather than blindly mixing PHEVs, evaluates via GroupShuffleSplit by VehId whenever >= 2 vehicles exist, exports .joblib + provenance metadata JSON, and enforces production vs synthetic-test-fixture isolation"
    - "VED vs eVED repository and dataset-content license distinctions (Apache 2.0 repo/VED dataset vs external Bitbucket/OSM/Google Maps ToS on eVED) and narrow Ann Arbor / 2013 Nissan Leaf pure-EV limitations are explicitly recorded in constants, DB metadata, and documentation"
    - "backend/ml/README.md clearly documents acquiring gsoh/VED, license compliance, pure-EV vs PHEV handling, and running full VED training"
    - "Offline pytest suite verifies VED XLSX/CSV ingestion, ICE/PHEV exclusion, GroupShuffleSplit by VehId, artifact persistence, and isolated tmp_path ml_models DB registration using clearly labeled synthetic test fixtures"
  artifacts:
    - path: "backend/ml/__init__.py"
      provides: "Python package exports for VED ML training utilities"
    - path: "backend/ml/train_ved_energy_model.py"
      provides: "Reproducible offline VED XLSX/CSV ingestion, scikit-learn training, held-out evaluation, and DB registry CLI"
    - path: "backend/ml/README.md"
      provides: "Step-by-step instructions for full VED download, VED vs eVED license verification, and CLI training"
    - path: "backend/tests/fixtures/ved_sample_static.csv"
      provides: "Small authentic gsoh/VED static table fixture (EV/PHEV + ICE rows)"
    - path: "backend/tests/fixtures/ved_sample_trips.csv"
      provides: "Small authentic gsoh/VED dynamic telemetry fixture with real-world VED headers and regen/discharge steps"
    - path: "backend/tests/test_ml_pipeline.py"
      provides: "Offline pytest integration tests for VED ingestion, training, evaluation, and ml_models registration"
  key_links:
    - from: "backend/ml/train_ved_energy_model.py"
      to: "backend/app/models/ml_model.py"
      via: "register_ml_model_in_db persisting real held-out metrics, license disclosures, and active flag"
    - from: "backend/tests/test_ml_pipeline.py"
      to: "backend/ml/train_ved_energy_model.py"
      via: "Testing load_ved_static_metadata, ingest_ved_dynamic_telemetry, train_and_evaluate_ved_model, and register_ml_model_in_db on VED-formatted fixtures"
---

# Plan 3.03: Milestone 3B — Real-World VED ML Ingestion, Training Pipeline & Fixture Tests

## Objective
Build the reproducible real-world Vehicle Energy Dataset (`gsoh/VED`) static XLSX (`openpyxl`) and dynamic CSV ingestion, scikit-learn training, held-out real-split evaluation, and `ml_models` registration pipeline (`backend/ml/train_ved_energy_model.py`), document full VED dataset acquisition and VED vs. eVED license compliance (`backend/ml/README.md`), and validate everything offline via clearly labeled synthetic test fixtures in `pytest`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/models/ml_model.py
- backend/app/db/session.py
- backend/pyproject.toml

## Tasks

<task type="auto">
  <name>Implement real-world gsoh/VED XLSX/CSV ingestion, training, held-out evaluation, and DB registry pipeline</name>
  <files>
    backend/ml/__init__.py
    backend/ml/train_ved_energy_model.py
  </files>
  <action>
    Implement `backend/ml/__init__.py` and `backend/ml/train_ved_energy_model.py` supporting authentic `gsoh/VED` CSV ingestion, group-split held-out evaluation, artifact persistence, and `ml_models` DB registration.

    Steps:
    1. Create `backend/ml/__init__.py` exporting core helpers and constants (`FEATURE_COLUMNS`, `VED_DATASET_NAME`, `VED_DATASET_LICENSE`, `VED_COVERED_CATEGORIES`, `VED_LIMITATIONS_DISCLOSURE`, `ingest_ved_dynamic_telemetry`, `load_ved_static_metadata`, `train_and_evaluate_ved_model`, `register_ml_model_in_db`).
    2. Create `backend/ml/train_ved_energy_model.py`:
       - Define explicit license & scope constants (ADR-003 & ADR-004):
         - `VED_DATASET_NAME = "Vehicle Energy Dataset (VED) — gsoh/VED Pure EV Telemetry Subset"`
         - `VED_DATASET_LICENSE` explicitly distinguishing `gsoh/VED` repo + hosted VED CSV/Excel files (Apache 2.0, requiring license/NOTICE retention, stating changes, and IEEE T-ITS Oh et al. citation; noting structural ambiguities of applying software licenses to raw data) from `zhangsl2013/eVED` (repo code Apache 2.0 vs external Bitbucket dataset files enriched via OpenStreetMap ODbL & Google Maps API ToS — NEVER assume Apache 2.0 covers eVED dataset files!).
         - `VED_COVERED_CATEGORIES = ["car"]`.
         - `VED_COVERED_PROFILES` explicitly recording narrow scope (`{"powertrain": "pure_ev", "allowed_makes_models": [{"make": "Nissan", "model": "Leaf", "model_year_range": [2013, 2013]}], "source_vehicles": "3 pure EVs (all 2013 Nissan Leaf) out of 27 PHEV/EVs in gsoh/VED", "region": "Ann Arbor, Michigan, USA"}`).
         - `VED_LIMITATIONS_DISCLOSURE` disclosing that `gsoh/VED` contains only 27 PHEV/EVs total including just **3 pure EVs (all 2013 Nissan Leaf models)** in Ann Arbor, Michigan; therefore it does **not** validate arbitrary global electric cars (e.g., Tata Nexon.ev, Hyundai IONIQ 5), has zero coverage for 2W/3W/buses/trucks/vans/pickups/commercial EVs, and lacks road grade or Indian traffic/road conditions.
       - Define `FEATURE_COLUMNS = ("distance_km", "avg_speed_kmh", "curb_weight_kg", "ambient_temp_c", "hvac_kw")`.
       - Implement `load_ved_static_metadata(static_path: Path) -> pd.DataFrame`:
         - Support authentic `.xlsx` files (`VED_Static_Data_PHEV&EV.xlsx`, `VED_Static_Data_ICE&HEV.xlsx`) via `pd.read_excel(static_path, engine="openpyxl")` as well as `.csv` test fixtures.
         - Validate authentic `gsoh/VED` static headers: `VehId`, `EngineType`, `Generalized_Weight[lb]` (converting lbs -> `curb_weight_kg` via `* 0.45359237`, handling `"NO DATA"` cleanly as `NaN`).
       - Implement `ingest_ved_dynamic_telemetry(csv_paths: Sequence[Path], static_df: pd.DataFrame | None = None, include_phev: bool = False) -> pd.DataFrame`:
         - Validate required authentic VED dynamic columns (`VehId`, `Trip`, `Timestamp(ms)`, `Vehicle Speed[km/h]`, `Outside Air Temperature[DegC]`, `HV Battery Current[A]`, `HV Battery Voltage[V]`).
         - When `static_df` is supplied, inner-join on `VehId` and filter strictly to `EngineType == "EV"` by default (excluding `ICE` and `PHEV` so gasoline engine operation via `Fuel Rate[L/hr]` is never blindly mixed into pure-EV electrical consumption; only allow `PHEV` when `include_phev=True` is explicitly passed with separate `dataset_scope` labeling).
         - Group by `(VehId, Trip)` sorted by `Timestamp(ms)`:
           - Compute $\Delta t_{\text{hr}} = \Delta \text{ms} / 3\_600\_000$ (skipping anomalous timestamp gaps `<= 0` or `> 60s`).
           - Trapezoidally/stepwise integrate `distance_km` from `Vehicle Speed[km/h]` and net battery energy `trip_kwh` from `P_kw = -(HV Battery Voltage[V] * HV Battery Current[A]) / 1000.0` (standard `gsoh/VED` convention: negative current = battery discharge `+kWh`, positive current = regen charging `-kWh`, so integrating `P_kw * dt_hr` yields net electrical energy consumed).
           - Compute mean `hvac_kw` from `Air Conditioning Power[kW]` (or `Air Conditioning Power[Watts] / 1000.0`) + `Heater Power[Watts] / 1000.0` (defaulting missing sensor columns/NaNs to `0.0`) and mean `ambient_temp_c` from `Outside Air Temperature[DegC]`.
           - Retain valid trips (`distance_km >= 0.5`, `trip_kwh > 0.01`, `10.0 <= wh_per_km <= 1000.0`) with `veh_id`, `trip_id`, `engine_type`, `distance_km`, `avg_speed_kmh`, `curb_weight_kg`, `ambient_temp_c`, `hvac_kw`, `trip_kwh`, `wh_per_km`.
       - Implement `train_and_evaluate_ved_model(..., dataset_origin: Literal["authentic_ved", "synthetic_test_fixture"] = "authentic_ved", ...) -> TrainingResult`:
         - Require `len(trips_df) >= 10` valid trips.
         - **Strict Validation Split**: Whenever `unique_vehicles >= 2`, ALWAYS use `GroupShuffleSplit(n_splits=1, test_size=..., random_state=random_state)` grouped by `veh_id` so trips from the same vehicle never leak across train and held-out validation splits! If `unique_vehicles == 1`, explicitly set `split_strategy = "trip_level_single_vehicle_only (no unseen-vehicle generalization)"` and append a clear split limitation warning.
         - Train scikit-learn `Pipeline` (`SimpleImputer(strategy="median")` + `StandardScaler()` + `GradientBoostingRegressor(random_state=random_state)`) predicting `wh_per_km` from `FEATURE_COLUMNS`.
         - Evaluate strictly on held-out test split (`X_test`, `y_test`) computing real `mae_kwh`, `rmse_kwh`, `r2_kwh`, `mae_wh_per_km`, `rmse_wh_per_km`, `r2_wh_per_km`, `sample_count`, `train_sample_count`, `test_sample_count`, `vehicle_count`, `train_vehicle_count`, `test_vehicle_count`, `split_strategy`, `split_limitations`, `dataset_origin`, `source_files`, `dataset_scope`, `covered_profiles`, and `trained_at` (never hardcoding or fabricating metrics).
         - Save `{version}.joblib` and `{version}_metadata.json` to `output_dir`.
       - Implement `register_ml_model_in_db(db: Session, result: TrainingResult, activate: bool = True, allow_fixture_for_test: bool = False) -> MLModel`:
         - **Production Integrity Guard**: If `result.dataset_origin != "authentic_ved"` and `not allow_fixture_for_test`, raise `ValueError("Synthetic test fixtures cannot be registered as production ML models")`!
         - Store `dataset_origin`, `source_files`, `dataset_scope`, `covered_profiles`, `split_strategy`, `split_limitations`, and real metrics inside `real_validation_metrics`, set previous `MLModel` rows inactive when `activate=True`, and upsert by `version`.
       - Implement CLI `main()` accepting `--dynamic-csv` (1+ paths/globs), `--static-file` (required `VED_Static_Data_PHEV&EV.xlsx` or `.csv` so ICE/PHEV rows cannot bypass `EngineType == "EV"` filtering), `--dataset-origin` (default `"authentic_ved"`), `--include-phev` (default `False`), `--version`, `--output-dir`, `--register-db`.

    AVOID: Generating synthetic physics-derived training rows inside `train_ved_energy_model.py` or hardcoding fake validation metrics.
    USE: Real `gsoh/VED` CSV ingestion, `GroupShuffleSplit` held-out validation, and explicit VED vs eVED license recording.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m ml.train_ved_energy_model --help ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/ml/train_ved_energy_model.py` CLI runs cleanly (`--help` exits `0`) and implements full VED ingestion, held-out evaluation, artifact saving, and DB registration.
  </done>
</task>

<task type="auto">
  <name>Document full VED dataset acquisition, VED vs eVED licensing, and training workflow in backend/ml/README.md</name>
  <files>
    backend/ml/README.md
  </files>
  <action>
    Write clear, beginner-friendly documentation in `backend/ml/README.md` covering full real-world VED model training and strict license compliance.

    Steps:
    1. Document how to clone/download `gsoh/VED` (`https://github.com/gsoh/VED`), including `VED_Static_Data_PHEV&EV.xlsx` / `VED_Static_Data_ICE&HEV.xlsx` and dynamic weekly CSV files (`VED_*.csv`).
    2. Explicitly contrast **repository vs dataset-content licensing**:
       - `gsoh/VED`: Apache 2.0 in the same GitHub repository (requires license/NOTICE retention, stating modifications, IEEE T-ITS Oh et al. paper citation, and noting software-license-on-data caveats).
       - `zhangsl2013/eVED`: GitHub repo code is Apache 2.0, **but** the dataset files live externally on Bitbucket (`datarepo/eved-dataset.git`) and incorporate **OpenStreetMap (ODbL)** and **Google Maps API** enrichments — do NOT assume Apache 2.0 covers eVED dataset files!
    3. Provide the exact Windows PowerShell command inside `backend/` to train and register a full VED pure-EV model:
       `.\.venv\Scripts\python.exe -m ml.train_ved_energy_model --dynamic-csv <path\to\VED_*.csv> --static-file <path\to\VED_Static_Data_PHEV&EV.xlsx> --version ved-ev-v1.0 --register-db`.
    4. Explain VoltPath's strict real-data-only policy (pure EV `EngineType == "EV"` default — 3 Nissan Leaf vehicles in VED — never blindly mixing PHEV gasoline trips, never training/validating on synthetic physics data, and Physics Calculator handles all unsupported vehicle profiles/categories).

    AVOID: Using `"VoltPath AI"` or suggesting synthetic data augmentation as empirical validation accuracy.
  </action>
  <verify>
    Push-Location backend; try { $readme = Get-Content -Raw ml/README.md; if ($readme -notmatch "gsoh/VED" -or $readme -notmatch "eVED" -or $readme -notmatch "Apache" -or $readme -match "VoltPath\s*AI") { throw "README checks failed" }; Write-Output "ML_README_OK" } finally { Pop-Location }
  </verify>
  <done>
    `backend/ml/README.md` documents full VED training, Apache 2.0 vs eVED Bitbucket/OSM/Google Maps ToS distinctions, and strict VoltPath branding.
  </done>
</task>

<task type="auto">
  <name>Create realistic VED-formatted offline CSV fixtures and run pytest ML pipeline tests</name>
  <files>
    backend/tests/fixtures/ved_sample_static.csv
    backend/tests/fixtures/ved_sample_trips.csv
    backend/tests/test_ml_pipeline.py
  </files>
  <action>
    Author **clearly labeled synthetic test fixtures** (`data_origin = "synthetic_test_fixture"`) following authentic `gsoh/VED` column headers and discharge/regen telemetry conventions (NOT authentic real-world observations, and NEVER registered into production `backend/voltpath.db`) and write offline tests in `backend/tests/test_ml_pipeline.py`.

    Steps:
    1. Create `backend/tests/fixtures/ved_sample_static.csv` with authentic VED static headers (`VehId,EngineType,Vehicle Class,Engine Configuration & Displacement,Transmission,Drive Wheels,Generalized_Weight[lb]`) containing 3 pure-EV vehicles (`EngineType=EV`, `VehId` 10, 455, 537), 1 PHEV (`EngineType=PHEV`, `VehId` 11), and 1 ICE control vehicle (`EngineType=ICE`, `VehId` 99), and document in `test_ml_pipeline.py` docstrings (never inside CSV rows, so CSV header parsing stays clean) that these files are synthetic test fixtures.
    2. Create `backend/tests/fixtures/ved_sample_trips.csv` with authentic VED dynamic headers (`DayNum,VehId,Trip,Timestamp(ms),Latitude[deg],Longitude[deg],Vehicle Speed[km/h],MAF[g/sec],Engine RPM[RPM],Absolute Load[%],Outside Air Temperature[DegC],Fuel Rate[L/hr],Air Conditioning Power[kW],Air Conditioning Power[Watts],Heater Power[Watts],HV Battery Current[A],HV Battery SOC[%],HV Battery Voltage[V]`) containing >= 16 multi-step pure-EV trips across `VehId` 10, 455, 537 (varying speeds, temperatures `-2°C` to `30°C`, AC/heater usage, and deceleration regen steps) plus 1 PHEV trip (`VehId=11`) and 1 ICE trip (`VehId=99`) that pure-EV ingestion must exclude by default.
    3. Create `backend/tests/test_ml_pipeline.py`:
       - Verify `load_ved_static_metadata` reads both `.csv` fixtures AND a dynamically written `.xlsx` file (`VED_Static_Data_PHEV&EV.xlsx` created in `tmp_path` via `openpyxl`), converts `Generalized_Weight[lb]` lbs -> `curb_weight_kg`, and rejects missing `EngineType` / `Generalized_Weight[lb]` headers.
       - Verify `ingest_ved_dynamic_telemetry` excludes `VehId=99` (`ICE`) and `VehId=11` (`PHEV`) by default, integrates distance and net kWh cleanly, and rejects CSVs missing `Outside Air Temperature[DegC]` or required VED headers (`ValueError`).
       - Verify `train_and_evaluate_ved_model(..., dataset_origin="synthetic_test_fixture")` uses `GroupShuffleSplit` grouped by `VehId` (with 3 vehicles, zero `VehId` overlap between `train` and `test`!), handles 1-vehicle fallback with explicit non-generalization disclosure, exports `.joblib` + metadata JSON with `dataset_origin == "synthetic_test_fixture"`, and computes finite real split metrics.
       - Verify `register_ml_model_in_db` **rejects** `synthetic_test_fixture` when `allow_fixture_for_test=False` (production guard!), and when `allow_fixture_for_test=True` inside isolated `tmp_path` SQLite DB persists `MLModel` cleanly without touching `backend/voltpath.db`.
    4. Run full `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.

    AVOID: Presenting synthetic test fixture metrics as genuine VED validation results or persisting fixture-trained models into production `backend/voltpath.db`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All tests in `tests/test_ml_pipeline.py` and existing backend tests pass offline inside `backend/.venv`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `backend/ml/train_ved_energy_model.py` ingests authentic `gsoh/VED` CSV columns, trains on held-out real splits, exports `.joblib` + metrics, and registers `ml_models` rows cleanly
- [ ] VED vs eVED repository/dataset-content licensing and category limitations are explicitly documented in code, DB metadata, and `backend/ml/README.md`
- [ ] Offline `pytest tests -v` verifies the entire VED pipeline using realistic VED-formatted CSV fixtures with zero regressions

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
