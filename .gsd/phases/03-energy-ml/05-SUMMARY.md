---
phase: 3
plan: 05
completed_at: 2026-12-03T22:39:00+05:30
---

# Summary: Plan 3.05 — Milestone 3B: Frontend Energy & Range Estimator UI (`/estimate`) & Navigation Wiring

## Results
- 3/3 tasks completed
- All `<verify>` checks passed:
  - Task 1 TypeScript check (`PREDICT_CLIENT_TSC_OK`)
  - Task 2 TypeScript check (`ESTIMATOR_UI_TSC_OK`)
  - Full Vitest suite (`npm run test`: `4 passed` test files, `19 passed` tests)
  - Next.js 15 production build (`npm run build`: prerendered `/`, `/_not-found`, `/estimate`, `/vehicles`, `/vehicles/compare`, and dynamic `/vehicles/[id]`)
  - Strict TypeScript check (`npm run typecheck`: `tsc --noEmit` exited `0`)
  - Logo & strict branding checks (`VoltPath_Neon_Emblem.png` and `frontend/public/VoltPath_Neon_Emblem.png` both `1080234` bytes with matching SHA-256 `0E76D19F946EA2CBBE87845B189EAD4D3E39F71A11BA150C1179614A507F0198`; `0` occurrences of `VoltPath AI` across `backend/app`, `backend/ml`, `backend/data`, and `frontend/src`)
  - Live dual-server FastAPI Uvicorn (`127.0.0.1:8015`) + Next.js (`127.0.0.1:3099`) verification (`PHASE3_DUAL_SERVER_OK`, HTTP `200` on `/`, `/estimate`, `/api/v1/predict/models`, `/api/v1/predict/physics`, `/api/v1/predict/range`, and `/api/v1/predict/ml`, both servers stopped cleanly afterward)
  - Regression backend pytest check (`54 passed, 2 warnings in 13.95s`)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Create `frontend/src/types/predict.ts` and typed `frontend/src/lib/predictApi.ts` reusing `getApiBaseUrl` & `ApiError` without fake local fallbacks | uncommitted (per parent instructions) | ✅ |
| 2 | Build responsive `EnergyEstimatorView.tsx` (`/estimate`), Suspense-wrapped `frontend/src/app/estimate/page.tsx`, and wire `Navbar.tsx` & `HomePage` CTA to `/estimate` | uncommitted (per parent instructions) | ✅ |
| 3 | Write `frontend/tests/energy-estimator.test.tsx` (6 tests) and verify full Vitest suite, `next build`, `tsc --noEmit`, branding/emblem SHA-256, and live dual-server check | uncommitted (per parent instructions) | ✅ |

## Deviations Applied
- Environment verification adjustment: Windows sandbox denies `fs.realpathSync.native` in Vite, `std::fs::canonicalize` in SWC (`os error 5`), and local port binding for dual-server checks, so `npm run test`, `npm run build`/`typecheck`, and the live `uvicorn` + `next start` smoke check were executed using `run_command` with `BypassSandbox: true`.
- Git staging/commit steps skipped per explicit parent invocation instructions (`Do NOT run git add, git commit, or git push`).

## Files Changed
- `frontend/src/types/predict.ts` — Defined `RoadCondition`, `CalculationMethod`, `BatteryCapacitySource`, `DatasetOrigin`, `ROAD_CONDITION_OPTIONS`, `EnergyFactorBreakdown`, `SpecAssumption`, `PhysicsPredictRequest`, `PhysicsPredictResponse`, `RangePredictRequest`, `LegEnergySummary`, `RangePredictResponse`, `MLCoveredProfileRule`, `MLCoveredProfiles`, `MLValidationMetrics`, `MLModelInfo`, `MLModelListResponse`, `MLPredictRequest`, and `MLPredictResponse`.
- `frontend/src/lib/predictApi.ts` — Added `predictPhysicsEnergy`, `predictBatteryAndRange`, `predictMlEnergy`, and `fetchMlModels` reusing `getApiBaseUrl` and `ApiError` from `@/lib/vehiclesApi` with explicit `ApiError` propagation on network/HTTP failures and zero fake fallback numbers.
- `frontend/src/components/predict/EnergyEstimatorView.tsx` — Built the interactive responsive Energy & Range Estimator UI featuring catalog EV selection across all 8 categories, `Physics-Based Calculator` vs `Empirical ML Predictor` mode toggles, live ML Model Transparency Panel (rendering `dataset_origin` badges distinguishing `Authentic VED` vs `Synthetic Test Fixture`, `covered_profiles`, `vehicle_count`, `sample_count`, `split_strategy`, held-out `MAE`/`RMSE`/`R²`, dataset license, or `"No Active Empirical ML Model Registered"`), full trip/weather/road/elevation/load/HVAC/SoC/buffer/round-trip/battery-override form, provenance pills (`estimated — physics_model` vs `estimated — ml_model`), Physics fallback disclosure banners, battery & range / `"Battery Capacity Unknown"` cards, Outbound/Return leg breakdown, semantic HTML table + bars for Physics Factor Breakdown (and honest not-applicable notice for ML inference), and `EnergyEstimatorRouteClient` parsing `?vehicleId=`.
- `frontend/src/app/estimate/page.tsx` — Added Next.js 15 Server Component `/estimate` page exporting `VoltPath` metadata and wrapping `<EnergyEstimatorRouteClient />` inside `<Suspense>`.
- `frontend/src/components/Navbar.tsx` — Wired `{ label: "Energy Estimator", href: "/estimate" }` and extended `isLinkActive` for `/estimate` while keeping strict `VoltPath` branding and `/VoltPath_Neon_Emblem.png`.
- `frontend/src/app/page.tsx` — Added `href: "/estimate"` and `ctaLabel: "Launch Energy & Range Estimator →"` on the `"energy-estimator"` pillar in `CORE_PILLARS`.
- `frontend/tests/energy-estimator.test.tsx` — Added 6 Vitest + React Testing Library DOM tests covering Navbar/Home `/estimate` routing + strict `VoltPath` branding, Physics null-spec assumptions + factor breakdown, Round-Trip + Low-Battery warning, `"Battery Capacity Unknown"` missing-capacity honesty, `Authentic VED` vs `Synthetic Test Fixture` badges + `covered_profiles`/`vehicle_count`/`sample_count`/`split_strategy`/metrics + uncovered `car`/`two_wheeler` Physics fallback disclosures, and HTTP 503 `role="alert"` Retry handling with zero fake fallback numbers.
- `.gsd/phases/03-energy-ml/05-SUMMARY.md` — Recorded execution results and empirical verification evidence.

## Verification
- Task 1 `<verify>`: `Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "PREDICT_CLIENT_TSC_OK" } finally { Pop-Location }` → ✅ Passed (`PREDICT_CLIENT_TSC_OK`, exit `0`).
- Task 2 `<verify>`: `Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "ESTIMATOR_UI_TSC_OK" } finally { Pop-Location }` → ✅ Passed (`ESTIMATOR_UI_TSC_OK`, exit `0`).
- Vitest (`npm run test` in `frontend/`): ✅ Passed (`4 passed` test files: `tests/branding.test.tsx` 3, `tests/vehicle-detail-compare.test.tsx` 5, `tests/vehicle-explorer.test.tsx` 5, `tests/energy-estimator.test.tsx` 6; `19 passed` total).
- Next.js build + TypeScript (`npm run build` and `npm run typecheck` in `frontend/`): ✅ Passed (7/7 static pages generated including `/estimate` `13.4 kB`, `tsc --noEmit` exit `0`).
- Branding & Emblem Check: ✅ Passed (`ROOT_SIZE=1080234`, `PUB_SIZE=1080234`, `SHA256=0E76D19F946EA2CBBE87845B189EAD4D3E39F71A11BA150C1179614A507F0198`, `BRANDING_AND_LOGO_OK`).
- Live Dual-Server Smoke Check (`uvicorn` `127.0.0.1:8015` + `next start` `127.0.0.1:3099`): ✅ Passed (`HOME=200 ESTIMATE=200 MODELS=200 PHYSICS=200 RANGE=200 ML=200`, `PHASE3_DUAL_SERVER_OK`).
- Backend Regression Check (`backend\.venv\Scripts\python.exe -m pytest backend\tests -q`): ✅ Passed (`54 passed, 2 warnings in 13.95s`).
