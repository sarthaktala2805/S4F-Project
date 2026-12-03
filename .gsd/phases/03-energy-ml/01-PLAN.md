---
phase: 3
plan: 01
wave: 1
depends_on: []
files_modified:
  - backend/app/schemas/predict.py
  - backend/app/services/__init__.py
  - backend/app/services/energy_physics.py
  - backend/app/services/battery_estimator.py
  - backend/app/api/v1/predict.py
  - backend/app/main.py
  - backend/tests/test_physics_and_range.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "POST /api/v1/predict/physics computes deterministic longitudinal physics energy (aero drag, rolling resistance, grade climb, regen recovery, drivetrain losses, HVAC/aux, ambient temp adjustment) and labels every output 'estimated — physics_model'"
    - "Missing/null EV specs (curb_weight_kg, drag_coefficient, frontal_area_m2) are handled transparently via category-level engineering baselines and disclosed explicitly in assumptions_used without mutating stored EV records"
    - "POST /api/v1/predict/range computes battery % consumed, remaining SoC %, remaining km, and low-battery warnings for both single-leg and round-trip trips (reversing elevation gain/loss on the return leg)"
    - "Missing usable_battery_kwh is handled honestly: derived conservatively (0.92x) when gross battery_capacity_kwh exists with explicit disclosure, or cleanly blocked when both usable and gross capacities are null unless user override is provided"
    - "All pytest physics boundary tests, API integration tests, and app.openapi()['paths'] route checks pass inside backend/.venv"
  artifacts:
    - path: "backend/app/schemas/predict.py"
      provides: "Pydantic v2 request and response schemas for physics energy prediction and battery/range estimation"
    - path: "backend/app/services/__init__.py"
      provides: "Services package exports"
    - path: "backend/app/services/energy_physics.py"
      provides: "Deterministic longitudinal vehicle dynamics calculator with transparent null-spec baseline assumptions"
    - path: "backend/app/services/battery_estimator.py"
      provides: "Single-leg and round-trip Battery/SoC/Range estimator with honest missing-capacity handling"
    - path: "backend/app/api/v1/predict.py"
      provides: "FastAPI router exposing POST /physics and POST /range"
    - path: "backend/app/main.py"
      provides: "FastAPI app mounting predict_router at /api/v1/predict"
    - path: "backend/tests/test_physics_and_range.py"
      provides: "Unit and integration tests verifying physics boundary equations, null-spec disclosures, round-trip elevation reversal, and battery/range edge cases"
  key_links:
    - from: "backend/app/api/v1/predict.py"
      to: "backend/app/services/energy_physics.py"
      via: "POST /api/v1/predict/physics invoking calculate_physics_energy"
    - from: "backend/app/api/v1/predict.py"
      to: "backend/app/services/battery_estimator.py"
      via: "POST /api/v1/predict/range invoking estimate_battery_and_range"
    - from: "backend/app/services/battery_estimator.py"
      to: "backend/app/services/energy_physics.py"
      via: "Computing outbound and return leg energy consumption"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/predict.py"
      via: "application.include_router(predict_router, prefix='/api/v1/predict', tags=['predict'])"
---

# Plan 3.01: Milestone 3A — Deterministic Physics Energy Calculator & Battery/Range Estimator

## Objective
Implement Milestone 3A's deterministic longitudinal physics energy calculator (`estimated — physics_model`) and battery/SoC/range estimator (`/api/v1/predict/physics` and `/api/v1/predict/range`). Ensure missing (`null`) vehicle aerodynamic, weight, and usable-battery specs in `backend/voltpath.db` are handled transparently with explicit engineering assumptions or honest capacity-missing disclosures, and verify all physical laws and boundary behaviors with `pytest`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/models/vehicle.py
- backend/app/schemas/vehicle.py
- backend/app/main.py
- backend/app/api/v1/vehicles.py
- backend/data/ev_seed.json

## Tasks

<task type="auto">
  <name>Create prediction Pydantic v2 schemas, longitudinal physics energy calculator, and battery/range estimator services</name>
  <files>
    backend/app/schemas/predict.py
    backend/app/services/__init__.py
    backend/app/services/energy_physics.py
    backend/app/services/battery_estimator.py
  </files>
  <action>
    Implement the Pydantic v2 contracts and deterministic physics + battery estimation modules under `backend/app/schemas/` and `backend/app/services/`.

    Steps:
    1. Create `backend/app/schemas/predict.py`:
       - Define `RoadCondition = Literal["dry", "wet", "rough", "highway", "urban", "hill"]` and `CalculationMethod = Literal["physics", "ml_empirical"]`.
       - Define `PhysicsPredictRequest`:
         - `vehicle_id: int = Field(gt=0)`
         - `distance_km: float = Field(gt=0, le=5000)`
         - `speed_kmh: float = Field(gt=0, le=250)`
         - `ambient_temp_c: float = Field(default=25.0, ge=-40, le=60)`
         - `road_condition: RoadCondition = "dry"`
         - `elevation_gain_m: float = Field(default=0.0, ge=0, le=15000)`
         - `elevation_loss_m: float = Field(default=0.0, ge=0, le=15000)`
         - `payload_kg: float = Field(default=0.0, ge=0, le=50000)`
         - `ac_hvac_enabled: bool = True`
         - Optional explicit spec overrides (`curb_weight_override_kg: float | None = Field(default=None, gt=0, le=50000)`, `drag_coefficient_override: float | None = Field(default=None, gt=0, le=2.0)`, `frontal_area_override_m2: float | None = Field(default=None, gt=0, le=20.0)`).
       - Define `RangePredictRequest(PhysicsPredictRequest)`:
         - `starting_soc_percent: float = Field(default=80.0, gt=0, le=100)`
         - `round_trip: bool = False`
         - `low_battery_threshold_percent: float = Field(default=20.0, ge=5, le=50)`
         - `usable_battery_override_kwh: float | None = Field(default=None, gt=0, le=2000)`
       - Define `EnergyFactorBreakdown`: `aero_drag_kwh`, `rolling_resistance_kwh`, `grade_climb_kwh`, `regen_recovery_kwh` (`<= 0`), `drivetrain_loss_kwh`, `hvac_aux_kwh`, `ambient_temp_adjustment_kwh`.
       - Define `SpecAssumption`: `field_name: str`, `assumed_value: float`, `unit: str | None`, `basis: str`.
       - Define `PhysicsPredictResponse`: `vehicle_id`, `vehicle_label`, `vehicle_category`, `calculation_method: Literal["physics"] = "physics"`, `provenance_label: str = "estimated — physics_model"`, `predicted_kwh`, `wh_per_km`, `trip_duration_hours`, `factor_breakdown: EnergyFactorBreakdown`, `assumptions_used: list[SpecAssumption]`, `limitations_notice: str`.
       - Define `LegEnergySummary` and `RangePredictResponse` (`vehicle_id`, `vehicle_label`, `vehicle_category`, `calculation_method`, `provenance_label`, `round_trip`, `total_distance_km`, `predicted_kwh`, `wh_per_km`, `legs: list[LegEnergySummary]`, `factor_breakdown: EnergyFactorBreakdown`, `starting_soc_percent`, `usable_battery_kwh_used: float | None`, `battery_capacity_source: Literal["verified_usable_kwh", "derived_from_gross_kwh", "user_override", "unavailable_missing_capacity"]`, `battery_consumed_percent: float | None`, `remaining_soc_percent: float | None`, `remaining_range_km: float | None`, `low_battery_warning: bool`, `insufficient_battery: bool`, `warnings: list[str]`, `assumptions_used: list[SpecAssumption]`, `limitations_notice: str`).
    2. Create `backend/app/services/energy_physics.py`:
       - Define `CATEGORY_PHYSICS_BASELINES: dict[str, CategoryPhysicsBaseline]` covering all 8 `VEHICLE_CATEGORIES` (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) with realistic engineering baselines (`curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`, `base_crr`, `drivetrain_efficiency`, `regen_efficiency`, `base_aux_kw`, `hvac_kw`, `supports_cabin_hvac`).
       - Resolve `curb_weight_kg`, `drag_coefficient`, and `frontal_area_m2` in order: `request override -> Vehicle DB field -> category baseline`. Whenever a DB field is `None` and no override is supplied, append a clear `SpecAssumption` describing the category engineering baseline used.
       - Compute deterministic longitudinal dynamics cleanly so all 7 breakdown components sum identically to `predicted_kwh`:
         - Air density $\rho(T) = 101325.0 / (287.058 * (ambient\_temp\_c + 273.15))$.
         - Speed $v = speed\_kmh / 3.6$ ($\text{m/s}$), distance $d_m = distance\_km * 1000.0$, duration $t_{hr} = distance\_km / speed\_kmh$.
         - Road condition rolling resistance multipliers (`dry`: 1.0x `base_crr`; `wet`: 1.25x; `rough`: 1.75x; `highway`: 1.0x; `urban`: 1.15x; `hill`: 1.25x) plus modest urban stop-and-go auxiliary/traction adjustment if `urban`.
         - Effective average route slope $\theta = \arctan((elevation\_gain\_m + elevation\_loss\_m) / d_m)$ clamped below $\pi/4$.
         - $E_{\text{aero,mech}} = 0.5 \cdot \rho \cdot C_d \cdot A \cdot v^2 \cdot d_m / 3\_600\_000$.
         - $E_{\text{roll,mech}} = C_{rr} \cdot m_{\text{total}} \cdot 9.81 \cdot \cos\theta \cdot d_m / 3\_600\_000$.
         - $E_{\text{climb,mech}} = m_{\text{total}} \cdot 9.81 \cdot elevation\_gain\_m / 3\_600\_000$.
         - $E_{\text{descent,mech}} = m_{\text{total}} \cdot 9.81 \cdot elevation\_loss\_m / 3\_600\_000$.
         - $propulsion\_elec = (E_{\text{aero,mech}} + E_{\text{roll,mech}} + E_{\text{climb,mech}}) / \eta_{\text{drive}}$.
         - `drivetrain_loss_kwh` = $propulsion\_elec - (E_{\text{aero,mech}} + E_{\text{roll,mech}} + E_{\text{climb,mech}})$.
         - `regen_recovery_kwh` = $-\min(\eta_{\text{regen}} \cdot E_{\text{descent,mech}},\ 0.85 \cdot propulsion\_elec)$.
         - $net\_traction\_elec = propulsion\_elec + regen\_recovery\_kwh$ (always `>= 0.15 * propulsion_elec`).
         - `ambient_temp_adjustment_kwh` = $0.0$ in `[15°C, 35°C]`, cold battery resistance overhead below `15°C` (`0.008 * (15 - T)` capped at `0.30` of `net_traction_elec`), thermal cooling overhead above `35°C` (`0.004 * (T - 35)` capped at `0.15` of `net_traction_elec`).
         - `hvac_aux_kwh` = $(base\_aux\_kw + hvac\_load\_kw) \cdot t_{hr}$ (applying cabin HVAC when `ac_hvac_enabled and supports_cabin_hvac`, scaling with $|ambient\_temp\_c - 22.0|$; disclose if `two_wheeler`/`three_wheeler` lacks enclosed cabin AC).
         - Round each of the 7 breakdown fields to 4 decimals and set `predicted_kwh = round(sum(7 breakdown fields), 4)` and `wh_per_km = round((predicted_kwh * 1000.0) / distance_km, 2)`.
    3. Create `backend/app/services/battery_estimator.py`:
       - Resolve usable battery kWh strictly without inventing unknown packs:
         - Override (`usable_battery_override_kwh`) -> `"user_override"`.
         - Else `vehicle.usable_battery_kwh` if not `None` -> `"verified_usable_kwh"`.
         - Else `vehicle.battery_capacity_kwh` if not `None` -> `"derived_from_gross_kwh"` (`round(0.92 * battery_capacity_kwh, 3)`) + explicit `SpecAssumption` + advisory warning.
         - Else -> `"unavailable_missing_capacity"` (`None`) + explicit warning blocking SoC/range output while preserving `predicted_kwh` and `wh_per_km`.
       - Support `round_trip: bool`: compute outbound leg `(elevation_gain_m, elevation_loss_m)` and, when `round_trip=True`, return leg `(elevation_loss_m, elevation_gain_m)` over the same distance/conditions, summing breakdowns and distances cleanly.
       - Compute `battery_consumed_percent`, `remaining_soc_percent` (clamped `>= 0.0`), `remaining_range_km`, `insufficient_battery`, `low_battery_warning`, and actionable `warnings`.
    4. Create `backend/app/services/__init__.py` exporting `calculate_physics_energy` and `estimate_battery_and_range`.

    AVOID: Silently fabricating `drag_coefficient`, `frontal_area_m2`, `curb_weight_kg`, or `usable_battery_kwh` without adding explicit `SpecAssumption` / `warnings`; AVOID pretending physics calculations are ML predictions; AVOID post-hoc clamping `predicted_kwh` independently of `factor_breakdown`.
    USE: Pure deterministic math where the 7 breakdown components sum identically to `predicted_kwh`, category-level fallback disclosures, and honest `unavailable_missing_capacity` handling when both usable and gross battery specs are `null`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.services.energy_physics import calculate_physics_energy, CATEGORY_PHYSICS_BASELINES; from app.services.battery_estimator import estimate_battery_and_range; assert len(CATEGORY_PHYSICS_BASELINES) == 8; print('PHYSICS_SERVICES_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `predict.py` schemas, `energy_physics.py`, and `battery_estimator.py` import cleanly inside `backend/.venv`, cover all 8 EV categories, and implement deterministic physics + battery estimation.
  </done>
</task>

<task type="auto">
  <name>Implement /api/v1/predict/physics and /api/v1/predict/range endpoints and mount predict router in main.py</name>
  <files>
    backend/app/api/v1/predict.py
    backend/app/main.py
  </files>
  <action>
    Create the FastAPI prediction router exposing `/physics` and `/range`, look up vehicles cleanly from SQLAlchemy, and mount the router at `/api/v1/predict` in `backend/app/main.py`.

    Steps:
    1. Create `backend/app/api/v1/predict.py` with `router = APIRouter()`:
       - Helper `_get_vehicle_or_404(db: Session, vehicle_id: int) -> Vehicle` raising `HTTPException(status_code=404, detail=f"Vehicle with id={vehicle_id} was not found.")` if missing.
       - `POST /physics` (`response_model=PhysicsPredictResponse`, summary `"Estimate trip energy consumption via deterministic physics model"`): fetches `Vehicle`, runs `calculate_physics_energy(vehicle, payload)`, returns `PhysicsPredictResponse`.
       - `POST /range` (`response_model=RangePredictResponse`, summary `"Estimate single-leg or round-trip battery usage, remaining SoC, and driving range"`): fetches `Vehicle`, runs `estimate_battery_and_range(vehicle, payload)`, returns `RangePredictResponse`.
    2. Update `backend/app/main.py`:
       - Import `predict_router` from `app.api.v1.predict`.
       - Mount `application.include_router(predict_router, prefix="/api/v1/predict", tags=["predict"])`.

    AVOID: Using `"VoltPath AI"` anywhere in docstrings, summaries, or responses; AVOID silently defaulting to dummy vehicle specs when `vehicle_id` does not exist (`404` required).
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); assert {'/api/v1/predict/physics', '/api/v1/predict/range'}.issubset(paths), paths; assert 'VoltPath AI' not in json.dumps(schema); print('PREDICT_3A_ROUTES_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/api/v1/predict/physics` and `/api/v1/predict/range` appear in `app.openapi()['paths']` with strict `VoltPath` branding.
  </done>
</task>

<task type="auto">
  <name>Write and run pytest unit and API integration tests for physics equations, null-spec assumptions, and battery/range estimator</name>
  <files>
    backend/tests/test_physics_and_range.py
  </files>
  <action>
    Write comprehensive unit and FastAPI `TestClient` tests against a real Alembic-migrated, seeded SQLite DB in `backend/tests/test_physics_and_range.py`, then run the full `pytest` suite.

    Steps:
    1. Create `backend/tests/test_physics_and_range.py` with an isolated `tmp_path` Alembic-migrated + seeded (`seed_ev_catalog`) SQLite DB fixture and a clean `get_db` override (`app.dependency_overrides.clear()` in `finally`).
    2. Write unit and API tests verifying:
       - **Labeling & breakdown sum**: `POST /api/v1/predict/physics` returns `calculation_method == "physics"`, `provenance_label == "estimated — physics_model"`, finite `predicted_kwh` and `wh_per_km`, and all 7 breakdown fields sum to `predicted_kwh`.
       - **Physics boundary cases**:
         - High speed (`110 km/h`) vs moderate speed (`50 km/h`) strictly increases `aero_drag_kwh`.
         - Uphill climb (`elevation_gain_m=600`) strictly increases `predicted_kwh` vs flat (`0 m`), while downhill (`elevation_loss_m=600`) triggers negative `regen_recovery_kwh` and reduces `predicted_kwh` vs flat.
         - Payload increase (`payload_kg=400` vs `0`) increases `rolling_resistance_kwh` and `grade_climb_kwh`.
         - AC/HVAC enabled vs disabled increases `hvac_aux_kwh` on passenger `car` / `bus`; cold (`-5°C`) and extreme heat (`42°C`) increase `predicted_kwh` vs nominal (`22°C`); `rough` and `wet` road conditions produce higher `rolling_resistance_kwh` than `dry`.
       - **Transparent null-spec assumptions**: Running `/api/v1/predict/physics` on seeded EVs with `null` `drag_coefficient` and `frontal_area_m2` (e.g., Tata Nexon.ev and Ather 450X) populates `assumptions_used` with explicit assumed field names/values/units while leaving DB rows untouched (`null`).
       - **Battery/SoC/Range estimator cases (`/api/v1/predict/range`)**:
         - Verified `usable_battery_kwh` vehicle -> `battery_capacity_source == "verified_usable_kwh"`.
         - Vehicle with `usable_battery_kwh=None` and `battery_capacity_kwh` present (e.g. Tata Nexon.ev) -> `battery_capacity_source == "derived_from_gross_kwh"` with disclosed assumption and warning.
         - Vehicle with BOTH `usable_battery_kwh=None` and `battery_capacity_kwh=None` (e.g. Tesla Model 3 RWD in seed) -> `battery_capacity_source == "unavailable_missing_capacity"`, `remaining_soc_percent is None`, `remaining_range_km is None`, and warning present; AND passing `usable_battery_override_kwh=57.5` uses `"user_override"` and computes SoC/range.
         - `round_trip=True` returns `total_distance_km == 2 * distance_km`, 2 `legs` (`outbound`, `return`) with swapped elevation gain/loss on return leg, and outbound + return `predicted_kwh` summing exactly to total `predicted_kwh` (symmetric when `elevation_gain_m == elevation_loss_m`).
         - Low-battery warning triggers when remaining SoC <= threshold, and `insufficient_battery=True` when trip consumption exceeds starting SoC.
         - Unknown `vehicle_id` -> `404`; invalid negative distance / out-of-bounds SoC -> `422`.
    3. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.

    AVOID: Mocking `energy_physics.py`, `battery_estimator.py`, or `Session`; test real calculations and real SQLite database queries.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All tests in `tests/test_physics_and_range.py` and existing Phase 1–2 tests pass inside `backend/.venv`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `POST /api/v1/predict/physics` computes deterministic physics consumption labeled `estimated — physics_model` with complete factor breakdown
- [ ] Null EV specs (`drag_coefficient`, `frontal_area_m2`, `curb_weight_kg`, `usable_battery_kwh`) trigger transparent engineering assumptions or honest missing-capacity disclosures without fabricating DB specs
- [ ] `POST /api/v1/predict/range` handles single-leg, round-trip (with swapped return elevation), remaining SoC %, remaining km, and low-battery warnings
- [ ] Full backend `pytest tests -v` passes with zero regressions

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1 using `backend/.venv/Scripts/python.exe`
- [ ] Must-haves confirmed via `app.openapi()['paths']` and `pytest`
- [ ] No regressions in tests
