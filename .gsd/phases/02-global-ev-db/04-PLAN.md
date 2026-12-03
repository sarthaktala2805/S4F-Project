---
phase: 2
plan: 04
wave: 4
depends_on: ["03"]
files_modified:
  - frontend/src/components/vehicles/VehicleDetailView.tsx
  - frontend/src/components/vehicles/VehicleComparisonMatrix.tsx
  - frontend/src/app/vehicles/[id]/page.tsx
  - frontend/src/app/vehicles/compare/page.tsx
  - frontend/src/app/page.tsx
  - frontend/tests/vehicle-detail-compare.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "/vehicles/[id] renders complete EV specifications, 3D category/generic fallback disclosure, and per-specification provenance citations (badge, source_url, source_type, market_country, model_year, last_verified_at, notes)"
    - "/vehicles/compare?ids=... renders a responsive side-by-side comparison matrix for 2-4 EVs with per-cell provenance badges and honest Unknown/Unavailable values (wrapped cleanly in Suspense for Next.js 15)"
    - "Home page EV Explorer pillar links to /vehicles without disturbing VoltPath branding or emblem integrity"
    - "Full Vitest suite, TypeScript typecheck, Next.js build, logo SHA-256 integrity, and live dual-server Uvicorn + Next.js verification all pass"
  artifacts:
    - path: "frontend/src/components/vehicles/VehicleDetailView.tsx"
      provides: "Detailed EV spec & per-field provenance citation view with honest Unknown/Unavailable and 3D fallback notices"
    - path: "frontend/src/components/vehicles/VehicleComparisonMatrix.tsx"
      provides: "Side-by-side comparison table/cards for 2-4 vehicles with per-spec provenance badges and source links"
    - path: "frontend/src/app/vehicles/[id]/page.tsx"
      provides: "Dynamic App Router /vehicles/[id] page delegating to VehicleDetailView"
    - path: "frontend/src/app/vehicles/compare/page.tsx"
      provides: "Suspense-wrapped App Router /vehicles/compare page reading ?ids= query params"
    - path: "frontend/src/app/page.tsx"
      provides: "Home page with direct Explore EVs CTA linking to /vehicles while preserving VoltPath branding"
    - path: "frontend/tests/vehicle-detail-compare.test.tsx"
      provides: "Vitest DOM tests verifying /vehicles/[id] citations, null spec honesty, and side-by-side comparison rendering"
  key_links:
    - from: "frontend/src/components/vehicles/VehicleDetailView.tsx"
      to: "frontend/src/lib/vehiclesApi.ts"
      via: "fetchVehicleDetail(vehicleId) calling GET /api/v1/vehicles/{id}"
    - from: "frontend/src/components/vehicles/VehicleComparisonMatrix.tsx"
      to: "frontend/src/lib/vehiclesApi.ts"
      via: "compareVehicles(vehicleIds) calling GET /api/v1/vehicles/compare?ids=..."
    - from: "frontend/src/app/page.tsx"
      to: "frontend/src/app/vehicles/page.tsx"
      via: "<Link href='/vehicles'> linking Home EV Explorer card to explorer route"
---

# Plan 2.04: EV Detail Citations (/vehicles/[id]), Side-by-Side Comparison (/vehicles/compare) & Full-Stack Verification

## Objective
Implement the `/vehicles/[id]` specification & provenance citation detail page, the `/vehicles/compare` side-by-side EV comparison view, and a home-page CTA linking directly into `/vehicles`. Verify the entire Phase 2 stack via Vitest component tests, TypeScript check, Next.js production build, emblem integrity check, zero `"VoltPath AI"` grep, and live dual-server FastAPI + Next.js HTTP verification.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- frontend/src/types/vehicle.ts
- frontend/src/lib/vehiclesApi.ts
- frontend/src/components/vehicles/ProvenanceBadge.tsx
- frontend/src/app/page.tsx
- frontend/tests/branding.test.tsx

## Tasks

<task type="auto">
  <name>Build VehicleDetailView and /vehicles/[id] page displaying full specs and per-field provenance citations</name>
  <files>
    frontend/src/components/vehicles/VehicleDetailView.tsx
    frontend/src/app/vehicles/[id]/page.tsx
  </files>
  <action>
    Implement the detailed EV specification and provenance citation view at `/vehicles/[id]`.

    Steps:
    1. Create `frontend/src/components/vehicles/VehicleDetailView.tsx` (`"use client"`, accepting `{ vehicleId: string }`):
       - Fetch `fetchVehicleDetail(vehicleId)` in `useEffect` with AbortController; show loading skeleton, `404` not-found state with link back to `/vehicles`, or error state with Retry button.
       - Render header breadcrumb (`← Back to Global EV Explorer` linking to `/vehicles`), Make + Model + Variant, Model Year, Market Country, Category badge, and `<ProvenanceSummaryStrip />`.
       - Render an explicit **3D Model Mapping & Fallback Notice** card: when `vehicle.is_generic_3d_fallback` is true, display `"3D Preview Notice: Generic <category> 3D model fallback (exact OEM 3D model unavailable)"` honoring REQ-20/SPEC.md!
       - Render a clean responsive specification & provenance table/cards listing every tracked technical spec (`battery_capacity_kwh`, `usable_battery_kwh`, `claimed_range_km`, `range_test_cycle`, `motor_power_kw`, `curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`, `max_ac_kw`, `max_dc_kw`, `supported_connectors`):
         - Value formatted via `formatSpecValue` (using the field's matching provenance status so `null` renders `"Unavailable"` or `"Unknown"`, never `"0"`).
         - Matching `<ProvenanceBadge status={prov.provenance_status} />`.
         - Human-readable `source_type` (`SOURCE_TYPE_LABELS`), `market_country`, `model_year`, formatted `last_verified_at`, optional `notes`, and clickable `<a href={prov.source_url} target="_blank" rel="noopener noreferrer">Source Citation</a>` when `source_url` is present (or `"No source citation"` when `null`).
       - Include a clean navigation link back to `/vehicles` (`Compare with other EVs in Explorer`).
    2. Create `frontend/src/app/vehicles/[id]/page.tsx` as an async Next.js 15 App Router page:
       ```tsx
       export default async function VehicleDetailPage({
         params,
       }: {
         params: Promise<{ id: string }>;
       }) {
         const { id } = await params;
         return <VehicleDetailView vehicleId={id} />;
       }
       ```

    AVOID: Fabricating placeholder numbers or rendering empty dashes instead of `"Unknown"`/`"Unavailable"`, or using `useSearchParams` without Suspense.
  </action>
  <verify>
    Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "DETAIL_VIEW_TSC_OK" } finally { Pop-Location }
  </verify>
  <done>
    `VehicleDetailView.tsx` and `/vehicles/[id]/page.tsx` compile cleanly under strict TypeScript and map every spec field to its provenance record and citation URL.
  </done>
</task>

<task type="auto">
  <name>Build VehicleComparisonMatrix, Suspense-wrapped /vehicles/compare page, and Home CTA link</name>
  <files>
    frontend/src/components/vehicles/VehicleComparisonMatrix.tsx
    frontend/src/app/vehicles/compare/page.tsx
    frontend/src/app/page.tsx
  </files>
  <action>
    Implement the responsive side-by-side EV comparison page (`/vehicles/compare`) and add a clean `/vehicles` link on the Home page EV Explorer card.

    Steps:
    1. Create `frontend/src/components/vehicles/VehicleComparisonMatrix.tsx` (`"use client"`, accepting `{ vehicleIds: number[] }`):
       - Validate `vehicleIds.length >= 2 && vehicleIds.length <= 4`; if fewer than 2 or more than 4 IDs are provided, show a helpful guidance panel with a `<Link href="/vehicles">` button to select 2–4 EVs from the Explorer (without firing an invalid request).
       - Call `compareVehicles(vehicleIds)` when `2 <= vehicleIds.length <= 4`. Handle loading, `404` / API error with Retry, and success states cleanly.
       - Render a responsive side-by-side comparison matrix:
         - Header row with each vehicle's Make, Model, Variant, Category, Market Country, Model Year, `<Link href={`/vehicles/${v.id}`}>Full Specs</Link>`, and a `Remove` button (updating displayed comparison or navigating to `/vehicles/compare?ids=...` when > 2 remain).
         - One row per `comparison_fields` item (`Battery Capacity`, `Usable Capacity`, `Claimed Range`, `Test Cycle`, `Motor Power`, `Curb Weight`, `Drag Coefficient`, `Frontal Area`, `Max AC Charging`, `Max DC Fast Charging`, `Supported Connectors`) showing:
           - Formatted spec value + unit (or `Unknown` / `Unavailable` for `null`)
           - Per-cell `<ProvenanceBadge status={prov.provenance_status} compact />`
           - Compact citation link when `source_url` exists.
         - Responsive layout: horizontal scroll container (`overflow-x-auto`) with sticky attribute column on smaller viewports so mobile/tablet users can compare all 2–4 EVs cleanly without broken layout.
    2. Create `frontend/src/app/vehicles/compare/page.tsx`:
       - Wrap a small client inner component (`ComparePageContent`) calling `useSearchParams()` inside `<Suspense fallback={...}>` so `next build` succeeds without Suspense boundary errors!
       - Parse `searchParams.get("ids")` (supporting comma-separated and repeated `?ids=` params) into unique positive integers and pass `vehicleIds` to `<VehicleComparisonMatrix vehicleIds={parsedIds} />`.
    3. Update `frontend/src/app/page.tsx`:
       - Inside the `ev-explorer` card (or alongside `CORE_PILLARS` link rendering), add a `<Link href="/vehicles">Explore Global EV Database →</Link>` CTA on the `ev-explorer` card while preserving all existing `<h1>VoltPath</h1>`, `/VoltPath_Neon_Emblem.png`, all 4 `<h2>` headings, and zero `"VoltPath AI"` text so `tests/branding.test.tsx` continues passing untouched!

    AVOID: Calling `useSearchParams()` outside a `<Suspense>` boundary in Next.js 15 App Router (causes `next build` failure) or modifying `VoltPath_Neon_Emblem.png` / existing `h2` headings in `page.tsx`.
  </action>
  <verify>
    Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `VehicleComparisonMatrix.tsx`, `/vehicles/compare/page.tsx`, and updated `page.tsx` pass strict `tsc --noEmit` and `next build` (including dynamic `/vehicles/[id]` and Suspense-wrapped `/vehicles/compare`).
  </done>
</task>

<task type="auto">
  <name>Write Vitest detail & comparison tests and run full Phase 2 end-to-end verification (tests, build, branding, live dual servers)</name>
  <files>
    frontend/tests/vehicle-detail-compare.test.tsx
  </files>
  <action>
    Write Vitest component tests for `VehicleDetailView` and `VehicleComparisonMatrix`, then execute full frontend/backend checks, emblem integrity check, `"VoltPath AI"` grep, and live dual-server verification.

    Steps:
    1. Create `frontend/tests/vehicle-detail-compare.test.tsx` importing `@testing-library/jest-dom/vitest`, `cleanup`, `render`, `screen`, `waitFor` from `@testing-library/react`, `VehicleDetailView`, `VehicleComparisonMatrix`, and `HomePage`:
       - Test 1 (**VehicleDetailView renders per-spec provenance badges, citation URLs, 3D fallback notice, and honest Unknown/Unavailable values**): stub `fetch` with a realistic `VehicleDetail` response containing verified fields (`battery_capacity_kwh: 3.7`, `source_url: "https://www.atherenergy.com/450x"`) and `null` fields (`drag_coefficient: null` with `"unknown"`, `max_dc_kw: null` with `"unavailable"`). Verify `"Verified"`, `"Unknown"`, `"Unavailable"`, clickable `"Source Citation"` `<a>` href, and `"Generic two_wheeler 3D model fallback"` text render accurately without `"VoltPath AI"`.
       - Test 2 (**VehicleDetailView renders 404 not-found cleanly**): stub `fetch` returning HTTP `404`; verify friendly not-found notice and link back to `/vehicles`.
       - Test 3 (**VehicleComparisonMatrix renders side-by-side matrix with per-cell provenance badges for 2 vehicles**): render `<VehicleComparisonMatrix vehicleIds={[1, 2]} />` with realistic `VehicleCompareResponse` JSON; assert `fetch` called `/api/v1/vehicles/compare?ids=1,2`, both vehicle titles appear as column headers, spec values and `"Unavailable"`/`"Unknown"` cells render with provenance badges, and `"VoltPath AI"` is absent.
       - Test 4 (**VehicleComparisonMatrix guards invalid <2 vehicle selection**): render `<VehicleComparisonMatrix vehicleIds={[1]} />`, verify guidance message renders without firing `fetch`.
    2. Run full frontend verification inside `frontend/`: `npm run test`, `npm run typecheck`, `npm run build`.
    3. Verify official emblem integrity (`D:\S4F-Project\VoltPath_Neon_Emblem.png` and `frontend/public/VoltPath_Neon_Emblem.png` both `1,080,234` bytes with matching SHA-256) and zero matches for `VoltPath\s+AI` across `backend/app`, `backend/data`, and `frontend/src`.
    4. Run live dual-server verification: start Uvicorn (`backend/.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8013`) and Next.js (`node .\node_modules\next\dist\bin\next start -p 3098 -H 127.0.0.1`), assert:
       - `http://127.0.0.1:8013/api/v1/vehicles` returns HTTP 200 with >= 16 vehicles covering all 8 categories,
       - `http://127.0.0.1:3098/vehicles`, `http://127.0.0.1:3098/vehicles/1`, and `http://127.0.0.1:3098/vehicles/compare?ids=1,2` all return HTTP 200 with `"VoltPath"` and zero `"VoltPath AI"`,
       - stop both servers cleanly in `finally`.

    AVOID: Mocking the React components under test or leaving orphan Uvicorn/Node processes running after verification.
  </action>
  <verify>
    Push-Location frontend; try { npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }; $rootHash = (Get-FileHash "D:\S4F-Project\VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; $pubHash = (Get-FileHash "D:\S4F-Project\frontend\public\VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; $rootLen = (Get-Item "D:\S4F-Project\VoltPath_Neon_Emblem.png").Length; $pubLen = (Get-Item "D:\S4F-Project\frontend\public\VoltPath_Neon_Emblem.png").Length; if ($rootHash -ne $pubHash -or $rootLen -ne 1080234 -or $pubLen -ne 1080234) { throw "Logo integrity check failed" }; $aiHits = Get-ChildItem -Path "backend\app","backend\data","frontend\src" -Recurse -File -Include *.py,*.json,*.ts,*.tsx | Select-String -Pattern "VoltPath\s+AI" -ErrorAction SilentlyContinue; if ($aiHits) { throw "Found prohibited VoltPath AI string" }; $pyExe = (Resolve-Path "backend\.venv\Scripts\python.exe").Path; $beDir = (Resolve-Path "backend").Path; $feDir = (Resolve-Path "frontend").Path; $be = Start-Process -FilePath $pyExe -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8013" -WorkingDirectory $beDir -PassThru -WindowStyle Hidden; $fe = Start-Process -FilePath "node" -ArgumentList ".\node_modules\next\dist\bin\next","start","-p","3098","-H","127.0.0.1" -WorkingDirectory $feDir -PassThru -WindowStyle Hidden; try { $ok = $false; for ($i=0; $i -lt 35; $i++) { Start-Sleep -Milliseconds 400; try { $api = Invoke-RestMethod -Uri "http://127.0.0.1:8013/api/v1/vehicles" -TimeoutSec 2; if ($api.total -ge 16) { $id1 = $api.items[0].id; $id2 = $api.items[1].id; $r1 = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:3098/vehicles" -TimeoutSec 2; $r2 = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:3098/vehicles/$id1" -TimeoutSec 2; $r3 = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:3098/vehicles/compare?ids=$id1,$id2" -TimeoutSec 2; if ($r1.StatusCode -eq 200 -and $r2.StatusCode -eq 200 -and $r3.StatusCode -eq 200) { if ($r1.Content -match "VoltPath\s+AI" -or $r2.Content -match "VoltPath\s+AI" -or $r3.Content -match "VoltPath\s+AI") { throw "VoltPath AI leaked" }; $ok = $true; break } } } catch {} }; if (-not $ok) { throw "Dual-server Phase 2 check failed" }; Write-Output "PHASE2_FULLSTACK_OK" } finally { if ($be -and -not $be.HasExited) { Stop-Process -Id $be.Id -Force }; if ($fe -and -not $fe.HasExited) { Stop-Process -Id $fe.Id -Force } }
  </verify>
  <done>
    All Vitest suites (`branding.test.tsx`, `vehicle-explorer.test.tsx`, `vehicle-detail-compare.test.tsx`), `tsc --noEmit`, `next build`, emblem integrity check, zero `"VoltPath AI"` grep, and live dual-server Uvicorn + Next.js checks pass.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `/vehicles/[id]` displays full technical specifications, 3D category fallback notice, and per-spec provenance badges + citations
- [ ] `/vehicles/compare` displays responsive side-by-side comparison for `2–4` EVs with per-cell provenance badges and `Unknown`/`Unavailable` null honesty
- [ ] Official emblem integrity and strict `"VoltPath"` branding (zero `"VoltPath AI"`) are preserved across backend and frontend
- [ ] Full `vitest`, `tsc --noEmit`, `next build`, and live Uvicorn + Next.js verification pass

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
