---
phase: 5
plan: 08
wave: 5
depends_on: ["02", "05", "06"]
files_modified:
  - frontend/src/types/admin.ts
  - frontend/src/lib/adminApi.ts
  - frontend/src/components/admin/AdminConsoleView.tsx
  - frontend/src/app/admin/page.tsx
  - frontend/src/components/common/ReportIssueModal.tsx
  - frontend/src/components/vehicles/VehicleDetailView.tsx
  - frontend/src/components/navigate/NavigateView.tsx
  - frontend/tests/admin.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "/admin strictly gates access to user.role === 'admin', showing Sign In prompt to guests and explicit 403 Admin Access Required notice to user/partner roles without firing admin API requests"
    - "AdminConsoleView enables managing EVs (preserving null missing specs), charging stations (preserving static-vs-live honesty with is_live_verified=false unless verified), users/roles, SDG partner verification, community reports moderation, and real ML model inspection/evaluation (never fabricating ML metrics)"
    - "ReportIssueModal enables authenticated users to submit POST /api/v1/reports corrections directly from VehicleDetailView (/vehicles/[id]) and NavigateView (/navigate), and NavigateView offers authenticated 'Save Route to Dashboard' via createSavedRoute"
    - "npm run build, npm run typecheck, and frontend/tests/admin.test.tsx + navigation.test.tsx + vehicle-detail-compare.test.tsx pass cleanly"
  artifacts:
    - path: "frontend/src/types/admin.ts"
      provides: "TypeScript interfaces for reports, admin overview, EV/station/user/SDG/ML governance"
    - path: "frontend/src/lib/adminApi.ts"
      provides: "Authenticated fetch helpers for /api/v1/reports and /api/v1/admin/*"
    - path: "frontend/src/components/admin/AdminConsoleView.tsx"
      provides: "Role-protected multi-tab Admin Console UI"
    - path: "frontend/src/app/admin/page.tsx"
      provides: "Next.js App Router /admin page"
    - path: "frontend/src/components/common/ReportIssueModal.tsx"
      provides: "Reusable data-correction report modal wired to POST /api/v1/reports"
    - path: "frontend/src/components/vehicles/VehicleDetailView.tsx"
      provides: "EV detail page wired with Report Spec Issue modal trigger"
    - path: "frontend/src/components/navigate/NavigateView.tsx"
      provides: "Navigation workspace wired with Save Route to Dashboard and Station/Route Report triggers"
    - path: "frontend/tests/admin.test.tsx"
      provides: "Vitest tests for admin role guard, moderation/ML tabs, and ReportIssueModal submission"
  key_links:
    - from: "frontend/src/components/admin/AdminConsoleView.tsx"
      to: "frontend/src/lib/adminApi.ts"
      via: "Admin API mutations gated behind user.role === 'admin'"
    - from: "frontend/src/components/common/ReportIssueModal.tsx"
      to: "frontend/src/lib/adminApi.ts"
      via: "submitCorrectionReport sending POST /api/v1/reports with Bearer token"
    - from: "frontend/src/components/navigate/NavigateView.tsx"
      to: "frontend/src/lib/dashboardApi.ts"
      via: "Authenticated Save Route to Dashboard button calling createSavedRoute"
---

# Plan 5.08: Milestone 5C (Part 2) — Admin Console (`/admin`), Correction Report Modal & Navigate Save-Route Integration

## Objective
Build the role-protected Admin Console (`/admin`) for platform governance (EVs, charging stations, users/roles, SDG 17 verification, community correction reports, and honest real-data ML model inspection), wire the reusable `ReportIssueModal` into `/vehicles/[id]` and `/navigate`, and add authenticated "Save Route to Dashboard" support inside `NavigateView.tsx`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- backend/app/schemas/admin.py
- frontend/src/context/AuthContext.tsx
- frontend/src/lib/dashboardApi.ts
- frontend/src/components/vehicles/VehicleDetailView.tsx
- frontend/src/components/navigate/NavigateView.tsx
- frontend/tests/navigation.test.tsx
- frontend/tests/vehicle-detail-compare.test.tsx

## Tasks

<task type="auto">
  <name>Create admin/report TypeScript types, adminApi.ts client, and role-protected /admin Console</name>
  <files>
    frontend/src/types/admin.ts
    frontend/src/lib/adminApi.ts
    frontend/src/components/admin/AdminConsoleView.tsx
    frontend/src/app/admin/page.tsx
  </files>
  <action>
    Implement typed admin/report contracts, API helpers, and the multi-tab `/admin` management console.

    Steps:
    1. Create `frontend/src/types/admin.ts` and `frontend/src/lib/adminApi.ts`:
       - Reuse `ApiError`, `getApiBaseUrl` (`vehiclesApi.ts`) and `buildAuthHeaders` (`authApi.ts`).
       - Wrap `submitCorrectionReport`, `fetchMyReports`, `fetchAdminOverview`, `adminCreateVehicle`, `adminUpdateVehicle`, `adminDeleteVehicle`, `adminCreateStation`, `adminUpdateStation`, `adminDeleteStation`, `adminFetchUsers`, `adminUpdateUser`, `adminFetchSdgPartners`, `adminVerifySdgPartner`, `adminFetchReports`, `adminReviewReport`, `adminFetchMlModels`, `adminSetMlModelActive`, `adminEvaluateMlModel`.
    2. Create `frontend/src/components/admin/AdminConsoleView.tsx` (`"use client"`):
       - Role gate using `useAuth()`:
         - Loading -> accessible `role="status"` skeleton.
         - Unauthenticated -> Sign In CTA linking to `/auth?next=/admin`.
         - Authenticated non-admin (`user.role !== "admin"`) -> explicit `403 Admin Access Required` alert panel (`role="alert"`) explaining `user`/`partner` accounts cannot access administrative controls, WITHOUT firing any `/api/v1/admin/*` API requests!
       - Admin Tabs (`Overview`, `EV Catalog`, `Charging Stations`, `Users & Roles`, `SDG 17 Partners`, `Reports`, `ML Models`):
         - **Overview**: summary counts, `vehicle_spec_provenance` status breakdown, and `live_verified_stations_count` honesty indicator.
         - **EV Catalog**: list catalog EVs, add new EV form (leaving optional blank numeric inputs as `null`, never coercing empty strings to `0`!), delete EV.
         - **Charging Stations**: list stations, create station form with explicit static-vs-live honesty badge keeping `is_live_verified=false` and `availability_status="unknown"` or `"unavailable"` by default, delete station.
         - **Users & Roles**: search users, change `role` (`user`/`partner`/`admin`) and toggle `is_active` (disabling controls on the currently logged-in admin's own row to mirror backend self-lockout protection).
         - **SDG 17 Partners**: list all SDG partners, Approve (`verified`) or Reject (`rejected`) pending organizations.
         - **Reports**: filter by `status` (`open`/`under_review`/`resolved`/`rejected`), review report with `admin_notes` and status update.
         - **ML Models**: display registered `MLModel` rows (version, algorithm, dataset name/license, covered categories, `real_validation_metrics` MAE/RMSE/R², `limitations_disclosure`), toggle active status (displaying backend `422` notice if `synthetic_test_fixture`), and real-data evaluation form (`static_path`, `dynamic_paths`, `version`) with clear disclosure that metrics come strictly from authentic local VED datasets and are never fabricated.
    3. Create `frontend/src/app/admin/page.tsx` with VoltPath metadata rendering `<AdminConsoleView />`.

    AVOID: Converting empty EV spec numeric inputs (`""`) into `0` (send `null` so missing values remain unverified/null); AVOID calling `/api/v1/admin/*` when `user?.role !== "admin"`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/admin` console builds cleanly and enforces strict client-side role gating before invoking admin endpoints.
  </done>
</task>

<task type="auto">
  <name>Create ReportIssueModal and wire it + Save Route to Dashboard into VehicleDetailView and NavigateView</name>
  <files>
    frontend/src/components/common/ReportIssueModal.tsx
    frontend/src/components/vehicles/VehicleDetailView.tsx
    frontend/src/components/navigate/NavigateView.tsx
  </files>
  <action>
    Give authenticated users clean in-context flows to report inaccurate EV/station/route data and save planned routes directly to `/dashboard`.

    Steps:
    1. Create `frontend/src/components/common/ReportIssueModal.tsx` (`"use client"`):
       - Props: `isOpen: boolean`, `onClose: () => void`, `targetType: "vehicle" | "station" | "route"`, `targetId?: number | null`, `targetLabel: string`, `suggestedFieldNames?: string[]`.
       - Uses `useAuth()`: if unauthenticated, shows a concise Sign In prompt linking to `/auth` inside the modal; if authenticated, submits `submitCorrectionReport(token, ...)` (`field_name`, `suggested_value`, `description`, optional `source_url`) with accessible `role="dialog"` & success confirmation state.
    2. Update `frontend/src/components/vehicles/VehicleDetailView.tsx`:
       - Add a `"Report Spec Correction"` button in the vehicle header that opens `<ReportIssueModal targetType="vehicle" targetId={vehicle.id} targetLabel={title} ... />`.
    3. Update `frontend/src/components/navigate/NavigateView.tsx`:
       - Add a `"Report Station Issue"` button inside the selected station inspector panel opening `<ReportIssueModal targetType="station" targetId={selectedStation.id} targetLabel={selectedStation.name} />`.
       - Add a `"Save Route to Dashboard"` button in the active route panel (using `useAuth()` + `createSavedRoute(token, ...)` from `@/lib/dashboardApi`): if unauthenticated, prompt/link cleanly to `/auth?next=/navigate`; if authenticated, save `activeRoute` (`geometry`, `strategy`, `distance_km`, `duration_min`, `predicted_kwh`, `starting_soc_percent`, `remaining_soc_percent`) and show a confirmation link to `/dashboard`!
       - Make sure existing `NavigateView` tests (`frontend/tests/navigation.test.tsx`) and `vehicle-detail-compare.test.tsx` continue passing with zero breaking changes!

    AVOID: Breaking any existing assertions or accessible button/heading names in `VehicleDetailView.tsx` or `NavigateView.tsx`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `ReportIssueModal` and `Save Route to Dashboard` compile cleanly and all existing Vitest suites (`navigation.test.tsx`, `vehicle-detail-compare.test.tsx`, etc.) remain green.
  </done>
</task>

<task type="auto">
  <name>Write Vitest suite for Admin Console and ReportIssueModal and verify all frontend tests</name>
  <files>
    frontend/tests/admin.test.tsx
  </files>
  <action>
    Write Vitest + React Testing Library tests in `frontend/tests/admin.test.tsx`.

    Steps:
    1. Create `frontend/tests/admin.test.tsx`:
       - Test 1 (**Role guard: guest & non-admin blocked**): render `<AdminConsoleView />` as guest -> sees Sign In CTA; render with `role: "user"` and `role: "partner"` -> sees `403 Admin Access Required` alert and `adminApi` fetches are NOT called (`0` calls).
       - Test 2 (**Admin tabs: Overview, Reports moderation, Station static-vs-live, ML metrics**): render as `role: "admin"`, verify Overview counts load, switch to `Reports` tab and resolve an open report via `adminReviewReport`, switch to `ML Models` tab and verify real `MAE`/`RMSE`/`R²` and limitations disclosure render without fabricating numbers.
       - Test 3 (**ReportIssueModal submission**): render `<ReportIssueModal targetType="vehicle" targetId={1} targetLabel="Tata Nexon.ev" isOpen onClose={...} />` as authenticated user, submit correction with `source_url`, verify `submitCorrectionReport` is called with expected payload, and confirm `"VoltPath AI"` never appears.
    2. Run `npm run build` -> `npm run typecheck` -> `npm run test` inside `frontend/`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `frontend/tests/admin.test.tsx` and all existing Vitest tests pass alongside `npm run build` and `npm run typecheck`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `/admin` strictly rejects guests and non-admin roles (`user`/`partner`) without invoking admin APIs
- [ ] AdminConsoleView covers Overview, EVs (null-preserving), Charging Stations (static-vs-live honest), Users & Roles, SDG Partners, Reports, and real ML Models
- [ ] `ReportIssueModal` works from `/vehicles/[id]` and `/navigate`, and `/navigate` lets authenticated users save routes to `/dashboard`

## Success Criteria
- [ ] `npm run build`, `npm run typecheck`, and `npm run test` all exit `0` in `frontend/`
- [ ] Zero regressions in `navigation.test.tsx` or `vehicle-detail-compare.test.tsx`
