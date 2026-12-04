---
phase: 5
plan: 07
wave: 4
depends_on: ["02", "04"]
files_modified:
  - frontend/src/types/sdg.ts
  - frontend/src/lib/sdgApi.ts
  - frontend/src/components/sdg/SdgHubView.tsx
  - frontend/src/app/sdg-hub/page.tsx
  - frontend/tests/sdg-hub.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "frontend/src/types/sdg.ts and frontend/src/lib/sdgApi.ts wrap /api/v1/sdg/* cleanly for public directory reads and authenticated partner/collaboration mutations"
    - "/sdg-hub displays the SDG 17 Partner Directory (filterable by sector, SDG focus area, country, and keyword) and Collaboration Requests board with honest Sample Profile vs Verified Partner badges"
    - "Role-aware submission forms let authenticated users/partners/admins publish collaboration requests, let partner/admin accounts register partner organization profiles (starting as pending), and show guests a Sign In CTA to /auth?next=/sdg-hub"
    - "npm run build, npm run typecheck, and frontend/tests/sdg-hub.test.tsx pass cleanly"
  artifacts:
    - path: "frontend/src/types/sdg.ts"
      provides: "TypeScript types for SDG sectors, focus areas, partners, collaborations, and filters"
    - path: "frontend/src/lib/sdgApi.ts"
      provides: "Public and authenticated API helpers for /api/v1/sdg/*"
    - path: "frontend/src/components/sdg/SdgHubView.tsx"
      provides: "Interactive SDG 17 Partner Directory, Initiative Board, and Submission UI"
    - path: "frontend/src/app/sdg-hub/page.tsx"
      provides: "Next.js App Router /sdg-hub page"
    - path: "frontend/tests/sdg-hub.test.tsx"
      provides: "Vitest tests for filtering, sample badges, role-based partner/collab submission, and VoltPath branding"
  key_links:
    - from: "frontend/src/components/sdg/SdgHubView.tsx"
      to: "frontend/src/lib/sdgApi.ts"
      via: "Fetching partner directory & initiatives and submitting new entries with Bearer token"
    - from: "frontend/src/components/sdg/SdgHubView.tsx"
      to: "frontend/src/context/AuthContext.tsx"
      via: "Checking user role (user/partner/admin) and token via useAuth()"
---

# Plan 5.07: Milestone 5B (Part 2) — SDG 17 Collaboration Hub UI (`/sdg-hub`)

## Objective
Build the responsive frontend UI for the independent **SDG 17 Collaboration Hub** (`/sdg-hub`) connecting EV manufacturers, charging providers, universities, research institutes, renewable energy organizations, policy NGOs, and fleet operators with multi-facet filtering, honest sample/verification badges, and role-aware submission workflows.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/schemas/sdg.py
- frontend/src/context/AuthContext.tsx
- frontend/src/lib/authApi.ts
- frontend/src/lib/vehiclesApi.ts

## Tasks

<task type="auto">
  <name>Create SDG 17 TypeScript types and sdgApi.ts client</name>
  <files>
    frontend/src/types/sdg.ts
    frontend/src/lib/sdgApi.ts
  </files>
  <action>
    Create typed contracts and API client functions matching `/api/v1/sdg/*`.

    Steps:
    1. Create `frontend/src/types/sdg.ts`:
       - Union types & human-readable label maps for `SDGSector` (`ev_manufacturer`, `charging_provider`, `university`, `research_institute`, `renewable_energy`, `policy_ngo`, `fleet_operator`), `SDGFocusArea` (`clean_energy_grid`, `charging_infrastructure`, `open_telemetry_research`, `battery_lifecycle`, `fleet_electrification`, `policy_standards`), `SDGVerificationStatus`, `SDGCollaborationType`, and `SDGCollaborationStatus`.
       - Interfaces: `SDGPartnerItem`, `SDGFacets`, `SDGPartnerListResponse`, `SDGPartnerQueryParams`, `SDGPartnerCreatePayload`, `SDGCollaborationItem`, `SDGCollaborationListResponse`, `SDGCollaborationQueryParams`, `SDGCollaborationCreatePayload`.
    2. Create `frontend/src/lib/sdgApi.ts`:
       - Reuse `ApiError`, `getApiBaseUrl` from `@/lib/vehiclesApi` and `buildAuthHeaders` from `@/lib/authApi`.
       - Implement `fetchSdgPartners(params?, signal?)`, `fetchSdgPartnerDetail(partnerId, signal?)`, `createSdgPartner(token, payload)`, `fetchSdgCollaborations(params?, signal?)`, `createSdgCollaboration(token, payload)`, `updateSdgCollaborationStatus(token, collabId, status)`, `deleteSdgCollaboration(token, collabId)`.

    AVOID: Duplicating URL/error parsing helpers from `vehiclesApi.ts`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `types/sdg.ts` and `lib/sdgApi.ts` compile cleanly (`npm run build` followed by `npm run typecheck` exit `0`).
  </done>
</task>

<task type="auto">
  <name>Build SdgHubView component and /sdg-hub App Router page</name>
  <files>
    frontend/src/components/sdg/SdgHubView.tsx
    frontend/src/app/sdg-hub/page.tsx
  </files>
  <action>
    Build the `/sdg-hub` directory, collaboration board, and role-aware submission UI.

    Steps:
    1. Create `frontend/src/components/sdg/SdgHubView.tsx` (`"use client"`):
       - Header highlighting UN **SDG 17 (Partnerships for the Goals)** and VoltPath's open sustainable mobility collaboration mission (no `"VoltPath AI"` anywhere).
       - Filter bar for **Partner Directory & Collaboration Initiatives**:
         - Keyword search (`q`)
         - Sector filter (`All Sectors` + all 7 `SDGSector` values)
         - SDG 17 Focus Area filter (`All Focus Areas` + all 6 `SDGFocusArea` values)
         - Country filter & Reset Filters button
       - **Partner Directory Grid**:
         - Display organization name, sector badge, SDG focus badge, city/country, description, validated external `website_url` (only `https://`/`http://` links with `rel="noopener noreferrer"`), and explicit badges:
           - `"Sample Directory Profile"` when `is_seed_sample === true`
           - `"Verified Partner"` / `"Pending Admin Verification"` / `"Rejected"` matching `verification_status`.
       - **Open Collaboration Initiatives & Research Requests Section**:
         - Filterable by collaboration status (`open`, `in_progress`, `closed`), showing title, summary, region focus, partner name (if attached), status badge, and creator controls (if `user && (user.role === "admin" || collab.created_by_user_id === user.id)` allow status toggle or delete).
       - **Role-Aware Submission Drawers/Panels**:
         - Guests (`!isAuthenticated`): clear CTA card linking to `/auth?next=/sdg-hub` and `/register?mode=register&next=/sdg-hub` explaining that anyone can browse publicly, while signing in enables posting collaboration requests or partner profiles.
         - Authenticated `user` / `partner` / `admin`: **"Publish Collaboration Request"** form (`title`, `summary`, `sector`, `sdg_focus_area`, `collaboration_type`, `region_focus`, `contact_email`, optional `partner_id` restricted to partners owned by current user unless admin).
         - Authenticated `partner` / `admin`: **"Register Partner Organization Profile"** form (`organization_name`, `sector`, `sdg_focus_area`, `country`, `city`, `website_url`, `contact_email`, `description`) with explicit disclosure that new profiles start as `pending` until reviewed by a platform admin. For `"user"` role, show a helpful note explaining that organization directory profiles require a `partner` account while regular users can submit collaboration requests directly.
    2. Create `frontend/src/app/sdg-hub/page.tsx` with VoltPath metadata rendering `<SdgHubView />`.
    3. Run `npm run build` BEFORE `npm run typecheck` inside `frontend/`.

    AVOID: Rendering unvalidated `javascript:` URLs in `website_url` / `external_url` links; AVOID hiding `is_seed_sample` behind "Verified" claims without distinguishing curated sample templates.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/sdg-hub` builds cleanly in Next.js 15 (`npm run build` followed by `npm run typecheck` exit `0`).
  </done>
</task>

<task type="auto">
  <name>Write Vitest suite for /sdg-hub and verify all frontend tests pass</name>
  <files>
    frontend/tests/sdg-hub.test.tsx
  </files>
  <action>
    Write Vitest + React Testing Library tests in `frontend/tests/sdg-hub.test.tsx`.

    Steps:
    1. Create `frontend/tests/sdg-hub.test.tsx`:
       - Test 1 (**Public browsing, filtering & honest sample/verification badges**): render `<SdgHubView />` as guest, verify `fetchSdgPartners` and `fetchSdgCollaborations` populate partner cards with `"Sample Directory Profile"` and verification badges, change sector filter (`"university"`) -> verifies `fetchSdgPartners` re-queries with `sector: "university"`.
       - Test 2 (**Guest vs Partner submission controls**): verify guest sees Sign In prompt (`/auth?next=/sdg-hub`) and no direct submission form; render with `AuthProvider` logged in as `role: "user"` -> can submit Collaboration Request (`createSdgCollaboration`), sees note that Partner Organization registration requires a `partner` account; render logged in as `role: "partner"` -> can submit Partner Organization Profile (`createSdgPartner`).
       - Test 3 (**Strict VoltPath branding**): confirm `"VoltPath AI"` never appears.
    2. Run `npm run build` -> `npm run typecheck` -> `npm run test` inside `frontend/`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `frontend/tests/sdg-hub.test.tsx` and all existing Vitest suites pass alongside `npm run build` and `npm run typecheck`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] Public users can browse and filter SDG 17 partners and collaboration requests by sector, focus area, country, and keyword
- [ ] Curated sample entries display explicit sample/verification badges honestly
- [ ] Authenticated users can publish collaboration requests, and `partner`/`admin` accounts can register partner organization profiles

## Success Criteria
- [ ] `npm run build`, `npm run typecheck`, and `npm run test` all exit `0` in `frontend/`
- [ ] Zero occurrences of `"VoltPath AI"` in `/sdg-hub`
