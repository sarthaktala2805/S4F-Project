# VoltPath Empirical EV Energy ML Pipeline (`gsoh/VED`)

This package trains, evaluates, and registers empirical EV energy consumption models for **VoltPath** using **real-world telemetry only** (ADR-003 and ADR-004).

> **Strict Real-Data-Only Policy**
>
> - VoltPath **never** trains or validates ML models on synthetic physics-generated data or test fixtures and presents those metrics as real-world accuracy.
> - Production ML registration (`register_ml_model_in_db`) rejects any run whose `dataset_origin != "authentic_ved"`.
> - By default, ingestion filters strictly to **pure EVs (`EngineType == "EV"`)** — only **3 pure EVs (all 2013 Nissan Leaf models)** out of 27 PHEV/EVs in `gsoh/VED` — rather than blindly mixing PHEV trips where gasoline combustion (`Fuel Rate[L/hr]`) powers part of the trip.
> - For all unsupported vehicle profiles and categories (arbitrary global passenger EVs such as Tata Nexon.ev or Hyundai IONIQ 5, as well as two-wheelers, three-wheelers, buses, trucks, vans, pickups, and commercial EVs), VoltPath transparently discloses the coverage gap and uses the **Physics-Based Energy Calculator** (`estimated — physics_model`).

---

## 1. Acquiring the Authentic `gsoh/VED` Dataset

1. Clone or download the official Vehicle Energy Dataset repository from GitHub:

   ```powershell
   git clone https://github.com/gsoh/VED.git
   ```

   Upstream URL: `https://github.com/gsoh/VED`

2. Locate the static vehicle metadata Excel workbooks and dynamic weekly CSV archives inside the cloned dataset:
   - **Static metadata**:
     - `Data/VED_Static_Data_PHEV&EV.xlsx` (required for pure-EV `EngineType == "EV"` filtering and `Generalized_Weight[lb]` conversion)
     - `Data/VED_Static_Data_ICE&HEV.xlsx` (ICE/HEV reference vehicles; excluded from pure-EV training)
   - **Dynamic telemetry**:
     - Weekly compressed/extracted CSV files (`VED_171101_week.csv`, `VED_171108_week.csv`, ..., `VED_*.csv`) containing second-by-second OBD-II telemetry (`VehId`, `Trip`, `Timestamp(ms)`, `Vehicle Speed[km/h]`, `Outside Air Temperature[DegC]`, `HV Battery Current[A]`, `HV Battery Voltage[V]`, `Air Conditioning Power[kW]` / `Air Conditioning Power[Watts]`, `Heater Power[Watts]`).

---

## 2. Dataset & Repository Licensing (`gsoh/VED` vs `zhangsl2013/eVED`)

Always verify **repository code licenses** separately from **dataset-content licenses** and upstream enrichments:

| Dataset | Repository License | Dataset-Content License & Terms | Usage & Redistribution Notes |
| :--- | :--- | :--- | :--- |
| **Vehicle Energy Dataset (`gsoh/VED`)** | **Apache 2.0** (GitHub repo) | Hosted in the same `gsoh/VED` GitHub repository under **Apache 2.0** | Retain `LICENSE` and `NOTICE` files, explicitly state any modifications, cite the IEEE T-ITS paper (*Oh et al., "Vehicle Energy Dataset (VED), A Large-Scale Dataset for Vehicle Energy Consumption Research", IEEE T-ITS*), and note the structural ambiguities of applying software licenses like Apache 2.0 to raw sensor data. |
| **Extended VED (`zhangsl2013/eVED`)** | **Apache 2.0** (GitHub repo code only) | Hosted externally on Bitbucket (`datarepo/eved-dataset.git`), **not** inside the GitHub repo; enriched with **OpenStreetMap (ODbL)** and **Google Maps API** data | **NEVER assume Apache 2.0 covers eVED dataset files.** You must verify Bitbucket repository terms separately, obey **OpenStreetMap ODbL** share-alike/attribution rules, and respect **Google Maps Platform Terms of Service** restrictions on redistributing or caching Google-derived elevation/road attributes. Prefer raw `gsoh/VED` plus open OSM/SRTM pipelines when redistributing. |

---

## 3. Training and Registering a Pure-EV Model (Windows PowerShell)

From the `backend/` directory (with the virtual environment dependencies installed via `pip install -r requirements.txt`):

```powershell
.\.venv\Scripts\python.exe -m ml.train_ved_energy_model --dynamic-csv <path\to\VED_*.csv> --static-file <path\to\VED_Static_Data_PHEV&EV.xlsx> --version ved-ev-v1.0 --register-db
```

### What the Pipeline Does

1. **Static XLSX/CSV Validation (`load_ved_static_metadata`)**: Reads `VED_Static_Data_PHEV&EV.xlsx` via `openpyxl`, verifies `VehId`, `EngineType`, and `Generalized_Weight[lb]`, handles `"NO DATA"` cleanly as `NaN`, and converts pounds to `curb_weight_kg`.
2. **Pure-EV Telemetry Ingestion (`ingest_ved_dynamic_telemetry`)**: Validates authentic `gsoh/VED` headers (`Outside Air Temperature[DegC]`, `HV Battery Current[A]`, `HV Battery Voltage[V]`, `Vehicle Speed[km/h]`, etc.), inner-joins on `VehId`, filters strictly to `EngineType == "EV"` by default (`--include-phev` is opt-in only and tagged separately in `dataset_scope`), integrates net battery discharge minus regenerative braking (`P_kw = -(V * I) / 1000.0`), and filters anomalous timestamp gaps (`<= 0` or `> 60s`) and invalid micro-trips.
3. **Group-Aware Held-Out Evaluation (`train_and_evaluate_ved_model`)**: Uses `GroupShuffleSplit` grouped by `VehId` whenever `>= 2` vehicles are present so trips from the same vehicle never leak across train and test splits (falling back to trip-level splitting with an explicit non-generalization warning only if a single vehicle is provided). Trains a `scikit-learn` `Pipeline` (`SimpleImputer` + `StandardScaler` + `GradientBoostingRegressor`) predicting `wh_per_km` from:
   - `distance_km`
   - `avg_speed_kmh`
   - `curb_weight_kg`
   - `ambient_temp_c`
   - `hvac_kw`
4. **Artifact Persistence & `ml_models` Registration (`register_ml_model_in_db`)**: Writes `ml_artifacts/<version>.joblib` and `ml_artifacts/<version>_metadata.json`, then records real held-out `mae_kwh`, `rmse_kwh`, `r2_kwh`, `mae_wh_per_km`, `rmse_wh_per_km`, `r2_wh_per_km`, `sample_count`, `split_strategy`, `dataset_origin`, `covered_profiles`, and license/scope disclosures in the `ml_models` table.

---

## 4. Known Empirical Scope & Limitations

- **Vehicle Diversity**: `gsoh/VED` contains 383 total vehicles in Ann Arbor, Michigan, USA — including 27 PHEV/EVs, of which only **3 are pure EVs (all 2013 Nissan Leaf)**.
- **Geography & Traffic**: Michigan climate, road geometry, and US driving cycles only; does not include road grade (`elevation`) or Indian urban/highway traffic and climate conditions.
- **Categories**: Only `car` (specifically 2013 Nissan Leaf pure EVs) has empirical VED coverage; `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, and `commercial` EVs have zero VED telemetry and always route through the Physics Calculator.
