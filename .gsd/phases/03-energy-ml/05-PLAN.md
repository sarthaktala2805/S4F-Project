---
phase: 3
plan: 05
wave: 5
depends_on: ["01", "04"]
files_modified:
  - frontend/src/types/predict.ts
  - frontend/src/lib/predictApi.ts
  - frontend/src/components/predict/EnergyEstimatorView.tsx
  - frontend/src/app/estimate/page.tsx
  - frontend/src/components/Navbar.tsx
  - frontend/src/app/page.tsx
  - frontend/tests/energy-estimator.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Frontend TypeScript contracts and API client call /api/v1/predict/physics, /range, /ml, and /models cleanly without fake local calculation fallbacks on API errors"
    - "Responsive Energy & Range Estimator UI at /estimate supports selecting any global EV across 8 categories, toggling Physics vs Empirical ML, single-leg vs round-trip, trip/weather/road/load/HVAC inputs, and optional usable battery override"
    - "Estimator UI visibly separates 'estimated — physics_model' vs 'estimated — ml_model', renders category-gap Physics fallback disclosures, displays factor breakdown + null-spec assumptions + ML real validation metrics/license, and blocks/discloses missing battery capacity honestly"
    - "Navbar 'Energy Estimator' link and Home Energy Estimator CTA route directly to /estimate while preserving strict VoltPath branding and VoltPath_Neon_Emblem.png SHA-256 integrity"
    - "Full frontend Vitest suite, tsc --noEmit, next build, logo/branding integrity check, and live dual-server Uvicorn + Next.js verification pass"
  artifacts:
    - path: "frontend/src/types/predict.ts"
      provides: "TypeScript interfaces matching /api/v1/predict/* schemas"
    - path: "frontend/src/lib/predictApi.ts"
      provides: "Typed fetch helpers (predictPhysicsEnergy, predictBatteryAndRange, predictMlEnergy, fetchMlModels) using getApiBaseUrl and ApiError"
    - path: "frontend/src/components/predict/EnergyEstimatorView.tsx"
      provides: "Interactive responsive Energy & Range Estimator client view"
    - path: "frontend/src/app/estimate/page.tsx"
      provides: "Next.js 15 App Router /estimate page wrapped cleanly in Suspense"
    - path: "frontend/src/components/Navbar.tsx"
      provides: "Updated Navbar wiring 'Energy Estimator' to /estimate"
    - path: "frontend/src/app/page.tsx"
      provides: "Updated Home page linking Energy Estimator pillar CTA to /estimate"
    - path: "frontend/tests/energy-estimator.test.tsx"
      provides: "Vitest React Testing Library DOM tests for Physics, Round-Trip, Missing-Battery, ML Metrics, Fallback Disclosure, and Navbar/Home routing"
  key_links:
    - from: "frontend/src/components/predict/EnergyEstimatorView.tsx"
      to: "frontend/src/lib/predictApi.ts"
      via: "predictBatteryAndRange, predictMlEnergy, and fetchMlModels calling /api/v1/predict/*"
    - from: "frontend/src/components/predict/EnergyEstimatorView.tsx"
      to: "frontend/src/lib/vehiclesApi.ts"
      via: "fetchVehicles populating the multi-category EV selector"
    - from: "frontend/src/components/Navbar.tsx"
      to: "frontend/src/app/estimate/page.tsx"
      via: "<Link href='/estimate'>Energy Estimator</Link>"
    - from: "frontend/src/app/page.tsx"
      to: "frontend/src/app/estimate/page.tsx"
      via: "Home energy-estimator pillar CTA link to /estimate"
---

# Plan 3.05: Milestone 3B — Frontend Energy & Range Estimator UI (`/estimate`) & Navigation Wiring

## Objective
Build the responsive Energy & Range Estimator web interface at `/estimate`, wire `"Energy Estimator"` in `Navbar.tsx` and the Home page pillar CTA to `/estimate` while strictly maintaining `"VoltPath"` branding (never `"VoltPath AI"`), and prove end-to-end correctness with Vitest DOM tests, TypeScript typechecking, `next build`, logo SHA-256 checks, and a live dual-server check.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- backend/app/schemas/predict.py
- frontend/src/types/vehicle.ts
- frontend/src/lib/vehiclesApi.ts
- frontend/src/components/Navbar.tsx
- frontend/src/app/page.tsx
- frontend/tests/branding.test.tsx

## Tasks

<task type="auto">
  <name>Create frontend prediction TypeScript types and typed /api/v1/predict API client</name>
  <files>
    frontend/src/types/predict.ts
    frontend/src/lib/predictApi.ts
  </files>
  <action>
    Define TypeScript contracts and typed `fetch` helpers for `/api/v1/predict/physics`, `/range`, `/ml`, and `/models`.

    Steps:
    1. Create `frontend/src/types/predict.ts`:
       - Exact union types `RoadCondition` (`"dry" | "wet" | "rough" | "highway" | "urban" | "hill"`), `CalculationMethod` (`"physics" | "ml_empirical"`), `BatteryCapacitySource`.
       - Interfaces `EnergyFactorBreakdown`, `SpecAssumption`, `PhysicsPredictRequest`, `PhysicsPredictResponse`, `RangePredictRequest`, `LegEnergySummary`, `RangePredictResponse` (`factor_breakdown: EnergyFactorBreakdown | null`), `MLModelInfo`, `MLModelListResponse`, `MLPredictRequest`, `MLPredictResponse`.
       - Helper constant `ROAD_CONDITION_OPTIONS` with slug and readable label (`Dry Asphalt`, `Wet Road`, `Rough / Unpaved`, `Highway Cruise`, `Urban Stop-and-Go`, `Hilly / Mountain`).
    2. Create `frontend/src/lib/predictApi.ts`:
       - Reuse `getApiBaseUrl` and `ApiError` from `@/lib/vehiclesApi` (avoiding duplicate URL/error boilerplate; if helpful, export a clean shared JSON request helper or keep concise GET/POST handling).
       - Implement `predictPhysicsEnergy(payload: PhysicsPredictRequest, signal?: AbortSignal): Promise<PhysicsPredictResponse>` (`POST /api/v1/predict/physics`).
       - Implement `predictBatteryAndRange(payload: RangePredictRequest, signal?: AbortSignal): Promise<RangePredictResponse>` (`POST /api/v1/predict/range`).
       - Implement `predictMlEnergy(payload: MLPredictRequest, signal?: AbortSignal): Promise<MLPredictResponse>` (`POST /api/v1/predict/ml`).
       - Implement `fetchMlModels(signal?: AbortSignal): Promise<MLModelListResponse>` (`GET /api/v1/predict/models`).
       - Throw `ApiError` cleanly on network or non-2xx errors; NEVER invent synthetic calculation results when the backend fails.

    AVOID: Duplicating `getApiBaseUrl` or `ApiError` across API modules or returning fake numbers when `fetch` fails.
  </action>
  <verify>
    Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "PREDICT_CLIENT_TSC_OK" } finally { Pop-Location }
  </verify>
  <done>
    `predict.ts` and `predictApi.ts` compile cleanly under strict TypeScript with zero duplicate client boilerplate and zero fake fallbacks.
  </done>
</task>

<task type="auto">
  <name>Build responsive EnergyEstimatorView (/estimate) and wire Navbar and Home CTA</name>
  <files>
    frontend/src/components/predict/EnergyEstimatorView.tsx
    frontend/src/app/estimate/page.tsx
    frontend/src/components/Navbar.tsx
    frontend/src/app/page.tsx
  </files>
  <action>
    Implement the responsive Energy & Range Estimator UI at `/estimate` and update `Navbar.tsx` and `page.tsx` links while preserving strict `"VoltPath"` branding.

    Steps:
    1. Create `frontend/src/components/predict/EnergyEstimatorView.tsx` (`"use client"`):
       - Fetch catalog EVs (`fetchVehicles({ limit: 100 })`) and ML model registry (`fetchMlModels()`) on mount, supporting optional `initialVehicleId?: number`. Render loading state and actionable Retry alert if catalog loading fails.
       - **EV Selector & Mode Toggle**:
         - `<select aria-label="Select Electric Vehicle">` listing EVs with make, model, variant, category label, and battery status (`usable_battery_kwh` or gross `battery_capacity_kwh` or `Battery Unknown`).
         - Mode buttons (`aria-pressed`): **Physics-Based Calculator** (`physics`) and **Empirical ML Predictor** (`ml_empirical`).
         - Display live ML Model Transparency Panel showing either active `MLModelInfo` (`version`, `algorithm`, `training_dataset_name`, `training_dataset_license`, `dataset_origin` badge clearly distinguishing **Authentic VED** vs **Synthetic Test Fixture**, `vehicle_count` / `sample_count` / `split_strategy`, real held-out `MAE / RMSE / R²`, `covered_categories` + `covered_profiles`, `limitations_disclosure`) OR honest `"No Active Empirical ML Model Registered"` notice from `disclosure_notice`.
       - **Trip & Battery Inputs Form**:
         - Distance (`km`), Average Speed (`km/h`), Ambient Temperature (`°C`), Road Condition select, Elevation Gain (`m`), Elevation Loss (`m`), Payload (`kg`), AC/HVAC checkbox/toggle, Starting SoC (`%`), Low-Battery Warning Buffer (`%`), Trip Type toggle (`Single-Leg` vs `Round-Trip`), and optional **Usable Battery Override (`kWh`)** input (highlighted cleanly whenever the chosen EV has missing `usable_battery_kwh` / `battery_capacity_kwh`).
         - On submit: call `predictBatteryAndRange` (passing `prediction_mode`), and when `ml_empirical` is active, also call `predictMlEnergy` so `/api/v1/predict/ml`'s `coverage_disclosure`, `model_info`, `fallback_reason`, and `limitations_notice` display alongside SoC & range!
       - **Honest Results & Visualizations**:
         - Clear provenance pill (`estimated — physics_model` vs `estimated — ml_model`).
         - Prominent **Category Coverage / Fallback Disclosure Alert** whenever `fallback_triggered === true`.
         - Energy KPI cards (`Predicted Energy (kWh)`, `Efficiency (Wh/km)`, `Total Distance (km)`).
         - Battery & Range card (`Battery Consumed %`, `Remaining SoC %`, `Remaining Range (km)`), explicit **Low-Battery Warning** / **Insufficient Battery** banner when triggered, **Outbound / Return** leg breakdown when `round_trip` is enabled, OR honest **Battery Capacity Unknown** message when `battery_capacity_source === "unavailable_missing_capacity"`.
         - **Physics Factor Breakdown** using semantic accessible horizontal bars & table (`Aero Drag`, `Rolling Resistance`, `Grade Climb`, `Regen Recovery`, `Drivetrain Losses`, `HVAC / Aux`, `Ambient Temp Adjustment`) when `factor_breakdown` is present, OR a clean `"Factor breakdown not applicable for empirical ML inference"` notice when `factor_breakdown === null` — avoiding `recharts` `ResponsiveContainer` sizing issues in `jsdom`.
         - **Assumptions & Limitations Disclosure** listing every `SpecAssumption` used for `null` EV specs plus ML dataset/license limitations.
    2. Create `frontend/src/app/estimate/page.tsx`:
       - Export `metadata = { title: "Energy & Range Estimator — VoltPath", ... }`.
       - Wrap a small client `searchParams` reader (parsing `?vehicleId=` cleanly) inside `<Suspense>` so Next.js 15 static prerendering succeeds cleanly.
    3. Update `frontend/src/components/Navbar.tsx`:
       - Update `{ label: "Energy Estimator", href: "/#energy-estimator" }` to `{ label: "Energy Estimator", href: "/estimate" }`.
       - Extend `isLinkActive` for `/estimate` and `/estimate/` while keeping `"VoltPath"` branding and `/VoltPath_Neon_Emblem.png` untouched.
    4. Update `frontend/src/app/page.tsx`:
       - Add `href: "/estimate"` and `ctaLabel: "Launch Energy & Range Estimator →"` on the `"energy-estimator"` pillar in `CORE_PILLARS`. Keep all pillar headings and `"VoltPath"` branding unchanged so `tests/branding.test.tsx` stays green.

    AVOID: Using `"VoltPath AI"` anywhere; avoiding `useSearchParams()` outside `<Suspense>`; avoiding hidden mock calculations when API requests fail.
  </action>
  <verify>
    Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "ESTIMATOR_UI_TSC_OK" } finally { Pop-Location }
  </verify>
  <done>
    `/estimate` page, `EnergyEstimatorView.tsx`, `Navbar.tsx`, and `page.tsx` compile cleanly under strict TypeScript.
  </done>
</task>

<task type="auto">
  <name>Write Vitest component tests for /estimate and verify full test suite, Next.js build, logo integrity, and live dual-server check</name>
  <files>
    frontend/tests/energy-estimator.test.tsx
  </files>
  <action>
    Write React Testing Library + Vitest DOM tests for the Energy & Range Estimator UI and navigation links, then verify full `vitest`, `tsc --noEmit`, `next build`, branding/logo integrity, and a live dual-server check (`uvicorn` + `next start`).

    Steps:
    1. Create `frontend/tests/energy-estimator.test.tsx` mocking `globalThis.fetch` with realistic `Response` payloads shaped identically to `/api/v1/vehicles`, `/api/v1/predict/models`, `/api/v1/predict/range`, and `/api/v1/predict/ml`:
       - **Test 1 (Navbar & Home CTA wiring + strict VoltPath branding)**: verifies `Navbar` `"Energy Estimator"` points to `/estimate`, `HomePage` `"Launch Energy & Range Estimator"` CTA points to `/estimate`, and `"VoltPath AI"` never appears.
       - **Test 2 (Physics calculation with null-spec assumptions disclosure)**: selects an EV with `null` `drag_coefficient` & `frontal_area_m2`, submits calculation, verifies `POST /api/v1/predict/range` call, `estimated — physics_model` label, `predicted_kwh`, `wh_per_km`, factor breakdown rows, and disclosed `assumptions_used`.
       - **Test 3 (Round-trip + Low-Battery warning)**: toggles `Round-Trip`, sets low starting SoC, submits, asserts `round_trip: true` payload, `Outbound` & `Return` leg cards, and Low-Battery warning alert.
       - **Test 4 (Missing battery capacity honesty)**: selects an EV with `null` `usable_battery_kwh` & `battery_capacity_kwh`, renders `"unavailable_missing_capacity"` response cleanly showing `"Battery Capacity Unknown"` notice without fabricating SoC%.
       - **Test 5 (Empirical ML mode: Covered profile metrics & dataset_origin vs uncovered car/two-wheeler Physics fallback disclosure)**: switches to `Empirical ML Predictor`, verifies `dataset_origin` badge, `covered_profiles`, and real `MAE / RMSE / R²` display on a covered profile, then tests an uncovered vehicle (both uncovered `car` profile and `two_wheeler`) and verifies explicit Physics fallback disclosure banner + `estimated — physics_model` label without displaying fake ML results.
       - **Test 6 (API failure retry state)**: verifies actionable `role="alert"` error message and zero fake fallback calculation results on HTTP 503.
    2. Run `npm run test`, `npm run typecheck`, and `npm run build` inside `frontend/`.
    3. Verify `"VoltPath AI"` has `0` hits across `backend/app`, `backend/ml`, `backend/data`, and `frontend/src`, verify `VoltPath_Neon_Emblem.png` SHA-256 matches between root and `frontend/public/`, and run a temporary dual-server check (`uvicorn` + `next start`) confirming HTTP `200` on `/`, `/estimate`, and `/api/v1/predict/*`.

    AVOID: Leaving any background server running after verification; ignoring `tsc` or Next.js `Suspense` build errors.
  </action>
  <verify>
    Push-Location frontend; try { npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }; $rootHash = (Get-FileHash "VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; $pubHash = (Get-FileHash "frontend\public\VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; if ($rootHash -ne $pubHash) { throw "Logo hash mismatch" }; $aiHits = Get-ChildItem backend\app,backend\ml,backend\data,frontend\src -Recurse -File | Select-String -Pattern "VoltPath\s*AI"; if ($aiHits) { throw "Found VoltPath AI branding leak" }; $be = Start-Process -FilePath "backend\.venv\Scripts\python.exe" -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8015" -WorkingDirectory "backend" -PassThru -WindowStyle Hidden; $fe = Start-Process -FilePath "node" -ArgumentList ".\node_modules\next\dist\bin\next","start","-H","127.0.0.1","-p","3099" -WorkingDirectory "frontend" -PassThru -WindowStyle Hidden; try { $ok = $false; for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 400; try { $r1 = Invoke-WebRequest -Uri "http://127.0.0.1:8015/api/v1/predict/models" -UseBasicParsing -TimeoutSec 2; $r2 = Invoke-WebRequest -Uri "http://127.0.0.1:3099/estimate" -UseBasicParsing -TimeoutSec 2; if ($r1.StatusCode -eq 200 -and $r2.StatusCode -eq 200) { $ok = $true; break } } catch {} }; if (-not $ok) { throw "Dual-server smoke check failed" }; Write-Output "PHASE3_DUAL_SERVER_OK" } finally { if ($be -and -not $be.HasExited) { Stop-Process -Id $be.Id -Force }; if ($fe -and -not $fe.HasExited) { Stop-Process -Id $fe.Id -Force } }
  </verify>
  <done>
    All Vitest suites (`branding.test.tsx`, `vehicle-explorer.test.tsx`, `vehicle-detail-compare.test.tsx`, `energy-estimator.test.tsx`), `tsc --noEmit`, `next build`, branding/logo integrity, and live dual-server checks pass cleanly.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `/estimate` page renders interactive Physics & Empirical ML Energy + Battery/Range Estimator with honest null-spec assumptions, single/round-trip legs, low-battery warnings, and category-gap fallback disclosures
- [ ] `Navbar.tsx` `"Energy Estimator"` link and Home pillar CTA route to `/estimate` with strict `"VoltPath"` branding and untouched `VoltPath_Neon_Emblem.png`
- [ ] Full `vitest run`, `tsc --noEmit`, `next build`, and live dual-server check pass with zero regressions

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
