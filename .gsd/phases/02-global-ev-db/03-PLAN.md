---
phase: 2
plan: 03
wave: 3
depends_on: ["02"]
files_modified:
  - frontend/src/types/vehicle.ts
  - frontend/src/lib/vehiclesApi.ts
  - frontend/src/components/vehicles/ProvenanceBadge.tsx
  - frontend/src/components/vehicles/VehicleExplorerView.tsx
  - frontend/src/app/vehicles/page.tsx
  - frontend/src/components/Navbar.tsx
  - frontend/tests/vehicle-explorer.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Frontend TypeScript types and API client call /api/v1/vehicles endpoints cleanly using configurable NEXT_PUBLIC_API_URL"
    - "ProvenanceBadge and formatting helpers display verified, estimated, unknown, and unavailable badges clearly and render null specs as Unknown or Unavailable (never 0 or fabricated numbers)"
    - "Responsive /vehicles Global EV Explorer supports keyword search, all 8 category filter pills, market/country, connector, and min range filters, plus selecting 2-4 EVs for comparison"
    - "Navbar 'EV Explorer' link navigates directly to /vehicles while preserving strict VoltPath branding and VoltPath_Neon_Emblem.png (all Phase 1 branding tests stay green)"
    - "Vitest component tests, tsc --noEmit, and next build pass cleanly"
  artifacts:
    - path: "frontend/src/types/vehicle.ts"
      provides: "TypeScript interfaces and label maps matching backend vehicle/provenance/compare schemas"
    - path: "frontend/src/lib/vehiclesApi.ts"
      provides: "Typed fetch helpers (fetchVehicles, fetchVehicleDetail, compareVehicles)"
    - path: "frontend/src/components/vehicles/ProvenanceBadge.tsx"
      provides: "Reusable ProvenanceBadge, ProvenanceSummaryStrip, and honest null-safe spec formatters"
    - path: "frontend/src/components/vehicles/VehicleExplorerView.tsx"
      provides: "Responsive EV Explorer UI with multi-facet filtering, provenance badges, and Compare selection tray"
    - path: "frontend/src/app/vehicles/page.tsx"
      provides: "Next.js App Router /vehicles page"
    - path: "frontend/src/components/Navbar.tsx"
      provides: "Updated Navbar wiring 'EV Explorer' directly to /vehicles"
    - path: "frontend/tests/vehicle-explorer.test.tsx"
      provides: "Vitest DOM tests covering search, 8-category filters, provenance badges, null honesty, and compare selection"
  key_links:
    - from: "frontend/src/components/vehicles/VehicleExplorerView.tsx"
      to: "frontend/src/lib/vehiclesApi.ts"
      via: "fetchVehicles(filters) querying GET /api/v1/vehicles"
    - from: "frontend/src/components/Navbar.tsx"
      to: "frontend/src/app/vehicles/page.tsx"
      via: "<Link href='/vehicles'>EV Explorer</Link>"
    - from: "frontend/src/components/vehicles/VehicleExplorerView.tsx"
      to: "/vehicles/[id] and /vehicles/compare"
      via: "Next.js <Link> actions on each EV card and the Compare tray"
---

# Plan 2.03: Frontend Types, Provenance Badges, Navbar Wiring & Global EV Explorer (/vehicles)

## Objective
Build the typed frontend API layer, reusable provenance badge and null-safe spec formatting components, and the responsive `/vehicles` Global EV Explorer page wired directly to `Navbar.tsx`. Ensure missing specs render honestly as `Unknown` or `Unavailable` with clear provenance indicators, allow selecting 2–4 EVs into a comparison tray, and verify with Vitest, TypeScript, and `next build`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- backend/app/schemas/vehicle.py
- frontend/src/components/Navbar.tsx
- frontend/src/app/layout.tsx
- frontend/src/app/globals.css
- frontend/tests/branding.test.tsx

## Tasks

<task type="auto">
  <name>Create frontend vehicle TypeScript types, API client, and ProvenanceBadge components</name>
  <files>
    frontend/src/types/vehicle.ts
    frontend/src/lib/vehiclesApi.ts
    frontend/src/components/vehicles/ProvenanceBadge.tsx
  </files>
  <action>
    Implement the shared TypeScript contracts, typed `fetch` API helpers, and provenance badge / formatting UI primitives.

    Steps:
    1. Create `frontend/src/types/vehicle.ts`:
       - Exact union types `VehicleCategory`, `ProvenanceStatus`, `ProvenanceSourceType`.
       - `ALL_VEHICLE_CATEGORIES` array with category slug + human label (`car` -> `Cars`, `two_wheeler` -> `Two-Wheelers`, `three_wheeler` -> `Three-Wheelers`, `bus` -> `Buses`, `truck` -> `Trucks`, `van` -> `Vans`, `pickup` -> `Pickups`, `commercial` -> `Commercial`).
       - `SOURCE_TYPE_LABELS` map (`oem_spec` -> `OEM Spec`, `gov_homologation` -> `Gov Homologation`, `manufacturer_brochure` -> `Manufacturer Brochure`, `open_dataset` -> `Open Dataset`, `physics_derived` -> `Physics Derived`).
       - Interfaces `ProvenanceSummary`, `VehicleSpecProvenance`, `VehicleSummary`, `VehicleDetail`, `VehicleFacets`, `VehicleListResponse`, `ComparisonFieldMeta`, `VehicleCompareResponse`, `VehicleQueryParams`.
    2. Create `frontend/src/lib/vehiclesApi.ts`:
       - Export `getApiBaseUrl()` resolving `(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/+$/, "")`.
       - Implement `fetchVehicles(params: VehicleQueryParams, signal?: AbortSignal): Promise<VehicleListResponse>` building clean query strings for `q`, `category`, `market_country`, `connector`, `min_range_km`, `sort_by`, `limit`, `offset`.
       - Implement `fetchVehicleDetail(vehicleId: string | number, signal?: AbortSignal): Promise<VehicleDetail>`.
       - Implement `compareVehicles(ids: number[], signal?: AbortSignal): Promise<VehicleCompareResponse>`.
       - Throw clear typed `ApiError` (with HTTP `status` and server `detail` message) on non-2xx responses — NEVER return mocked fallback EVs if the backend request fails!
    3. Create `frontend/src/components/vehicles/ProvenanceBadge.tsx`:
       - Export `ProvenanceBadge({ status, compact })`:
         - `verified` -> emerald pill (`Verified`)
         - `estimated` -> amber pill (`Estimated`)
         - `unknown` -> slate pill (`Unknown`)
         - `unavailable` -> rose/zinc pill (`Unavailable`)
       - Export `ProvenanceSummaryStrip({ summary })` showing counts of Verified, Estimated, Unknown, Unavailable fields cleanly on vehicle cards.
       - Export `formatSpecValue(value: number | string | string[] | null | undefined, unit?: string, fallbackStatus?: ProvenanceStatus)`:
         - If `value === null || value === undefined || (Array.isArray(value) && value.length === 0)`: return `fallbackStatus === "unavailable" ? "Unavailable" : "Unknown"`.
         - Otherwise format numbers cleanly with optional unit (e.g. `465 km`, `40.5 kWh`, `0.29`).

    AVOID: Returning synthetic/mock EV arrays on network errors or displaying `null` numeric specs as `0` or `-`.
  </action>
  <verify>
    Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "FRONTEND_TYPES_AND_BADGE_OK" } finally { Pop-Location }
  </verify>
  <done>
    `vehicle.ts`, `vehiclesApi.ts`, and `ProvenanceBadge.tsx` compile cleanly under strict TypeScript with zero mock fallbacks and honest `Unknown`/`Unavailable` null formatting.
  </done>
</task>

<task type="auto">
  <name>Build responsive VehicleExplorerView, /vehicles page, and wire Navbar EV Explorer link</name>
  <files>
    frontend/src/components/vehicles/VehicleExplorerView.tsx
    frontend/src/app/vehicles/page.tsx
    frontend/src/components/Navbar.tsx
  </files>
  <action>
    Build the responsive Global EV Explorer interface on `/vehicles` and update `Navbar.tsx` so "EV Explorer" links directly to `/vehicles`.

    Steps:
    1. Update `frontend/src/components/Navbar.tsx`:
       - Change `{ label: "EV Explorer", href: "/#ev-explorer" }` to `{ label: "EV Explorer", href: "/vehicles" }`.
       - Keep the exact label `"EV Explorer"`, exact `<img src="/VoltPath_Neon_Emblem.png" alt="VoltPath emblem" ... />`, strict `"VoltPath"` text (never `"VoltPath AI"`), and mobile menu behavior intact so existing `tests/branding.test.tsx` tests keep passing!
       - Optionally add subtle active link highlighting using `usePathname()` from `next/navigation` (safe if `pathname` is `null` in Vitest).
    2. Create `frontend/src/components/vehicles/VehicleExplorerView.tsx` (`"use client"`):
       - Header section explaining VoltPath Global EV Explorer & strict per-spec verification (zero invented specs).
       - Filter & Search controls:
         - Keyword search input (`aria-label="Search EVs"`, placeholder `"Search make, model, variant, or market..."`)
         - All 8 category filter buttons/pills (`All Categories` + all 8 `ALL_VEHICLE_CATEGORIES`) with `aria-pressed` state
         - Market/Country `<select>`, Connector Type `<select>`, Minimum Range (km) numeric `<input>`, Sort `<select>` (`make`, `range_desc`, `battery_desc`, `year_desc`), and `Reset Filters` button
       - Results state:
         - Loading skeleton state while fetching
         - Clear actionable error alert (with Retry button) if the API request fails
         - Empty state when 0 vehicles match filters (with Reset button)
         - Responsive card grid (`grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3`) where each card renders:
           - Make, Model, Variant, Model Year, Market Country, Category pill
           - Key specs (`Battery`, `Usable`, `Claimed Range` + cycle, `Max DC`, `Connectors`) via `formatSpecValue` (honestly displaying `Unknown`/`Unavailable` for `null` fields)
           - `<ProvenanceSummaryStrip summary={vehicle.provenance_summary} />`
           - Generic 3D model notice pill when `vehicle.is_generic_3d_fallback` is true
           - `<Link href={`/vehicles/${vehicle.id}`}>View Specs &amp; Citations</Link>`
           - Compare toggle button (`Compare` / `Selected for Compare`) managing 2–4 selected vehicle IDs (showing a clear non-intrusive limit hint if user tries to add a 5th vehicle).
       - Sticky / prominent **Compare Selection Tray** when >= 1 vehicle is selected:
         - Displays selected vehicle chips with individual remove (`×`) buttons and `Clear`.
         - Shows `"Select at least 2 EVs to compare"` when 1 is selected, and an active `<Link href={`/vehicles/compare?ids=${selectedIds.join(",")}`}>Compare Selected ({selectedIds.length})</Link>` when 2–4 are selected.
    3. Create `frontend/src/app/vehicles/page.tsx` rendering `<VehicleExplorerView />` with VoltPath page metadata (`title: "Global EV Explorer — VoltPath"`).

    AVOID: Renaming `"EV Explorer"` in `Navbar.tsx` (which would break `tests/branding.test.tsx`), using `"VoltPath AI"`, or crashing on `null` vehicle attributes.
  </action>
  <verify>
    Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "EXPLORER_ROUTE_TSC_OK" } finally { Pop-Location }
  </verify>
  <done>
    `/vehicles` page, `VehicleExplorerView.tsx`, and updated `Navbar.tsx` compile cleanly under `tsc --noEmit` with zero errors.
  </done>
</task>

<task type="auto">
  <name>Write Vitest component tests for /vehicles Explorer and verify branding, typecheck, and build</name>
  <files>
    frontend/tests/vehicle-explorer.test.tsx
  </files>
  <action>
    Write thorough React Testing Library + Vitest DOM tests in `frontend/tests/vehicle-explorer.test.tsx` and run `vitest`, `next build`, and `tsc --noEmit`.

    Steps:
    1. Create `frontend/tests/vehicle-explorer.test.tsx`:
       - Import `@testing-library/jest-dom/vitest`, `cleanup`, `fireEvent`, `render`, `screen`, `waitFor` from `@testing-library/react`, `vi`, `afterEach`, `describe`, `expect`, `it` from `vitest`.
       - Use `vi.spyOn(globalThis, "fetch")` returning real `Response` objects shaped identically to `VehicleListResponse` (including vehicles across categories, e.g., `car` with verified specs and `two_wheeler` / `three_wheeler` with `null` `usable_battery_kwh`, `max_dc_kw`, `drag_coefficient`!). Clean up mocks and DOM in `afterEach`.
       - Test 1 (**Renders all 8 category buttons, vehicle cards, provenance badges, and honest Unknown/Unavailable values**): verifies all 8 category labels appear, fetched vehicles render with `"Verified"` / `"Unknown"` / `"Unavailable"` provenance counts, missing specs show `"Unknown"` (not `"0"`), and `"VoltPath AI"` never appears.
       - Test 2 (**Category pill click and search query trigger updated `/api/v1/vehicles` fetch parameters**): click `"Two-Wheelers"` pill and type `"Ather"` into search input; assert `fetch` was called with URL containing `category=two_wheeler` and `q=Ather`.
       - Test 3 (**Compare selection tray enforces 2–4 selection & constructs `/vehicles/compare?ids=...` link**): select 2 EV cards, verify Compare tray displays 2 selected vehicles and renders a link with `href="/vehicles/compare?ids=..."`.
       - Test 4 (**API error state displays actionable retry UI with no fake fallback vehicles**): mock `fetch` 500/network failure, verify error banner + Retry button appear and zero fake vehicle cards render.
    2. Run `npm run test`, `npm run build`, and `npm run typecheck` inside `frontend/` and verify all tests (including Phase 1 `tests/branding.test.tsx`) pass!

    AVOID: Mocking `VehicleExplorerView` or `ProvenanceBadge` components; test real rendered DOM interactions against realistic `fetch` Response payloads.
  </action>
  <verify>
    Push-Location frontend; try { npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All Vitest suites (`branding.test.tsx` + `vehicle-explorer.test.tsx`), `next build`, and `tsc --noEmit` exit `0`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `Navbar.tsx` links `"EV Explorer"` to `/vehicles` while keeping strict `"VoltPath"` branding and `/VoltPath_Neon_Emblem.png`
- [ ] `/vehicles` supports all 8 category filters, keyword search, market/connector/min-range filters, provenance summary badges, honest `Unknown`/`Unavailable` null rendering, and 2–4 EV comparison selection
- [ ] `vitest run`, `next build`, and `tsc --noEmit` pass with zero regressions

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
