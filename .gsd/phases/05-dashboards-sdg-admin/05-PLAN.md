---
phase: 5
plan: 05
wave: 3
depends_on: ["02", "03"]
files_modified:
  - frontend/src/types/dashboard.ts
  - frontend/src/lib/dashboardApi.ts
  - frontend/src/components/dashboard/EnergyAnalyticsPanel.tsx
  - frontend/src/components/dashboard/UserDashboardView.tsx
  - frontend/src/app/dashboard/page.tsx
  - frontend/tests/dashboard.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "frontend/src/types/dashboard.ts and frontend/src/lib/dashboardApi.ts wrap /api/v1/dashboard/* with Bearer auth headers and ApiError handling"
    - "/dashboard displays an auth-protected workspace for Garage EVs (add/primary/SoC/remove), Saved Routes (list/launch in /navigate/delete), Journey Logger (log trip + optional actual_kwh), and Energy Analytics charts"
    - "EnergyAnalyticsPanel uses accessible inline SVG + Tailwind charts (no ResizeObserver/Recharts jsdom layout failures) clearly distinguishing predicted kWh vs. user-logged actual kWh without inventing missing actuals"
    - "npm run build, npm run typecheck, and frontend/tests/dashboard.test.tsx pass cleanly"
  artifacts:
    - path: "frontend/src/types/dashboard.ts"
      provides: "TypeScript interfaces mirroring backend /api/v1/dashboard/* schemas"
    - path: "frontend/src/lib/dashboardApi.ts"
      provides: "Authenticated CRUD and summary API helpers for user dashboard"
    - path: "frontend/src/components/dashboard/EnergyAnalyticsPanel.tsx"
      provides: "Personal energy analytics KPIs and accessible SVG comparison/trend charts"
    - path: "frontend/src/components/dashboard/UserDashboardView.tsx"
      provides: "Interactive User Dashboard workspace for garage EVs, saved routes, and journeys"
    - path: "frontend/src/app/dashboard/page.tsx"
      provides: "Next.js App Router /dashboard page"
    - path: "frontend/tests/dashboard.test.tsx"
      provides: "Vitest tests for guest gate, garage management, journey logging, and analytics rendering"
  key_links:
    - from: "frontend/src/components/dashboard/UserDashboardView.tsx"
      to: "frontend/src/lib/dashboardApi.ts"
      via: "Authenticated fetch/mutate operations using token from useAuth()"
    - from: "frontend/src/components/dashboard/UserDashboardView.tsx"
      to: "frontend/src/components/dashboard/EnergyAnalyticsPanel.tsx"
      via: "Passing DashboardSummaryResponse.analytics into chart/KPI visualizations"
---

# Plan 5.05: Milestone 5A (Part 3) — User Dashboard UI (`/dashboard`)

## Objective
Build the authenticated User Dashboard frontend (`/dashboard`) allowing EV drivers and fleet users to manage their EV garage (`user_vehicles`), inspect and reopen saved routes (`saved_routes`), log trips with optional actual energy consumption (`journeys`), and explore personal energy analytics charts (`EnergyAnalyticsPanel`).

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- backend/app/schemas/dashboard.py
- frontend/src/context/AuthContext.tsx
- frontend/src/lib/authApi.ts
- frontend/src/lib/vehiclesApi.ts
- frontend/src/types/vehicle.ts

## Tasks

<task type="auto">
  <name>Create dashboard TypeScript types and authenticated dashboardApi.ts client</name>
  <files>
    frontend/src/types/dashboard.ts
    frontend/src/lib/dashboardApi.ts
  </files>
  <action>
    Create typed contracts and authenticated fetch helpers matching `/api/v1/dashboard/*`.

    Steps:
    1. Create `frontend/src/types/dashboard.ts`:
       - Interfaces mirroring `backend/app/schemas/dashboard.py`: `GarageVehicleBrief`, `UserVehicleItem`, `UserVehicleCreatePayload`, `UserVehicleUpdatePayload`, `SavedRouteItem`, `SavedRouteCreatePayload`, `JourneyItem`, `JourneyCreatePayload`, `JourneyUpdatePayload`, `MethodEnergyBreakdown`, `CategoryEnergyBreakdown`, `JourneyAnalyticsPoint`, `EnergyAnalyticsSummary`, `DashboardSummaryResponse`.
    2. Create `frontend/src/lib/dashboardApi.ts`:
       - Reuse `ApiError`, `getApiBaseUrl` from `@/lib/vehiclesApi` and `buildAuthHeaders` from `@/lib/authApi`.
       - Implement shared `requestDashboardJson<T>(path, token, { method, body, signal })`: handles `204 No Content` cleanly without calling `response.json()`, parses FastAPI `detail` strings/lists on non-2xx responses into `ApiError`.
       - Export `fetchDashboardSummary(token)`, `fetchGarageVehicles(token)`, `addGarageVehicle(token, payload)`, `updateGarageVehicle(token, id, payload)`, `deleteGarageVehicle(token, id)`, `fetchSavedRoutes(token)`, `createSavedRoute(token, payload)`, `deleteSavedRoute(token, id)`, `fetchJourneys(token)`, `createJourney(token, payload)`, `updateJourney(token, id, payload)`, `deleteJourney(token, id)`.

    AVOID: Attempting `await response.json()` on HTTP `204 No Content` DELETE responses.
    USE: `buildAuthHeaders(token)` for all dashboard requests.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `types/dashboard.ts` and `lib/dashboardApi.ts` compile cleanly (`npm run build` followed by `npm run typecheck` exit `0`).
  </done>
</task>

<task type="auto">
  <name>Build EnergyAnalyticsPanel SVG charts, UserDashboardView, and /dashboard page</name>
  <files>
    frontend/src/components/dashboard/EnergyAnalyticsPanel.tsx
    frontend/src/components/dashboard/UserDashboardView.tsx
    frontend/src/app/dashboard/page.tsx
  </files>
  <action>
    Build the personal energy analytics visualization panel and complete `/dashboard` workspace.

    Steps:
    1. Create `frontend/src/components/dashboard/EnergyAnalyticsPanel.tsx`:
       - Render summary KPI cards: Total Distance (`km`), Total Predicted Energy (`kWh`), Logged Actual Energy (`kWh` or explicit `"Not logged yet"` when `total_actual_kwh === null`), Average Efficiency (`Wh/km`), and Prediction vs. Actual Delta (`%` over paired trips only).
       - Render an accessible inline SVG bar comparison chart (`<svg role="img" aria-label="Predicted vs actual trip energy chart">`) comparing `predicted_kwh` (cyan) and `actual_kwh` (emerald, when logged) across recent journeys, plus an SVG/CSS breakdown by calculation method (`physics` vs `ml_empirical`) and EV category.
       - Include an explicit honesty note stating that predicted energy reflects `physics` or `ml_empirical` model outputs while actual energy appears only when logged by the driver.
    2. Create `frontend/src/components/dashboard/UserDashboardView.tsx` (`"use client"`):
       - Use `useAuth()`:
         - While `isLoading`, show accessible loading skeleton (`role="status"`).
         - When unauthenticated (`!isAuthenticated || !token`), render a clear VoltPath sign-in callout linking to `/auth?next=/dashboard` and `/register?next=/dashboard` without invoking protected endpoints.
       - When authenticated, fetch `fetchDashboardSummary(token)`, `fetchGarageVehicles(token)`, `fetchSavedRoutes(token)`, `fetchJourneys(token)`, and catalog EVs (`fetchVehicles({ limit: 100 })`) in parallel.
       - **Section 1 — My EV Garage**:
         - Form to add an EV from the catalog with optional `nickname`, `current_soc_percent` (0–100%), and `is_primary` checkbox.
         - Garage cards showing vehicle specs, primary badge, SoC indicator + inline SoC updater, `"Set Primary"` button, `"Estimate Energy"` (`/estimate?vehicleId=...`) & `"Navigate"` (`/navigate?vehicleId=...`) links, and `"Remove"` button.
       - **Section 2 — Saved Routes**:
         - Cards listing saved route name, origin -> destination, strategy badge, distance/duration/predicted kWh, calculation method (`physics` vs `ml_empirical`), SoC summary, `"Log as Journey"` shortcut prefilling the Journey Logger form, `"Open in Navigate"` link (`/navigate?vehicleId=...`), and `"Delete"` button.
       - **Section 3 — Journey Logger & History**:
         - Form to log a journey: `title`, `origin_label`, `destination_label`, optional `vehicle_id` / `saved_route_id`, `distance_km`, `predicted_kwh`, optional `actual_kwh`, `calculation_method` (`physics` | `ml_empirical`), `start_soc_percent`, `end_soc_percent`, `notes`, plus an **"Auto-Estimate kWh"** button calling `predictPhysicsEnergy` / `predictMlEnergy` from `@/lib/predictApi` (supplying `speed_kmh` e.g. `50` or derived from `distance_km / (duration_min / 60)`) when `vehicle_id` and `distance_km` are set (reusing Phase 3 energy prediction APIs directly!).
         - Journey history table/cards with inline `"Update Actual kWh"` editor and `"Delete"` button.
       - **Section 4 — Personal Energy Analytics**: render `<EnergyAnalyticsPanel analytics={summary.analytics} />`.
    3. Create `frontend/src/app/dashboard/page.tsx` with VoltPath metadata rendering `<UserDashboardView />`.
    4. Run `npm run build` BEFORE `npm run typecheck` inside `frontend/`.

    AVOID: Using `recharts` `ResponsiveContainer` (causes React 19 peer dependency conflicts and 0x0 `ResizeObserver` issues in Vitest `jsdom`); USE lightweight accessible inline SVG + Tailwind bar/trend charts instead.
    AVOID: Calling `/api/v1/dashboard/*` when `token` is null.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/dashboard` compiles cleanly under Next.js 15 (`npm run build` followed by `npm run typecheck` exit `0`).
  </done>
</task>

<task type="auto">
  <name>Write Vitest suite for /dashboard and run all frontend checks</name>
  <files>
    frontend/tests/dashboard.test.tsx
  </files>
  <action>
    Write comprehensive Vitest + React Testing Library tests in `frontend/tests/dashboard.test.tsx`.

    Steps:
    1. Create `frontend/tests/dashboard.test.tsx`:
       - Test 1 (**Unauthenticated guest prompt**): render `<UserDashboardView />` without authenticated session -> verify Sign In CTA to `/auth?next=/dashboard` renders and zero calls to `dashboardApi` occur.
       - Test 2 (**Authenticated dashboard data & garage CRUD**): wrap in `<AuthProvider>` (mocking `localStorage` token + `authApi.fetchCurrentUser`), mock `dashboardApi` & `vehiclesApi.fetchVehicles`, verify Garage EV card, Saved Route card, Journey history, and `<svg role="img">` analytics chart render with `physics` vs `actual_kwh` metrics; test adding a garage EV (`addGarageVehicle`) and toggling `Set Primary` (`updateGarageVehicle`).
       - Test 3 (**Journey logging with optional actual_kwh**): submit Journey Logger form, verify `createJourney` receives `actual_kwh`, `predicted_kwh`, and `calculation_method`, and updated analytics re-renders without `"VoltPath AI"` anywhere.
    2. Run `npm run build` -> `npm run typecheck` -> `npm run test` inside `frontend/`.

    AVOID: Leaving unhandled async state updates outside `waitFor` in Vitest tests.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `frontend/tests/dashboard.test.tsx` and all existing Vitest suites pass alongside `npm run build` and `npm run typecheck`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] Guests visiting `/dashboard` see a clean Sign In prompt without firing unauthorized API calls
- [ ] Authenticated users can manage Garage EVs, Saved Routes, Logged Journeys, and inspect SVG Energy Analytics charts
- [ ] Missing `actual_kwh` is displayed honestly (`"Not logged yet"`) rather than fabricated

## Success Criteria
- [ ] `npm run build`, `npm run typecheck`, and `npm run test` all exit `0` in `frontend/`
- [ ] Zero occurrences of `"VoltPath AI"` anywhere in dashboard code
