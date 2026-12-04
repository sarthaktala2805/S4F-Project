---
phase: 5
plan: 09
wave: 6
depends_on: ["05", "07", "08"]
files_modified:
  - frontend/src/app/layout.tsx
  - frontend/src/components/Navbar.tsx
  - frontend/src/app/page.tsx
  - frontend/tests/branding.test.tsx
  - frontend/package.json
  - frontend/package-lock.json
  - frontend/playwright.config.ts
  - frontend/e2e/voltpath.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "RootLayout wraps the entire Next.js app in AuthProvider so session state stays synchronized across all pages and Navbar"
    - "Navbar.tsx routes 'SDG 17 Hub' to /sdg-hub, preserves exact primary link labels ('Overview', 'EV Explorer', 'Energy Estimator', 'Navigate', 'SDG 17 Hub') so branding.test.tsx stays green, and exposes Auth (/auth), User Dashboard (/dashboard), Admin Console (/admin for admin role), and Sign Out controls on both desktop and mobile"
    - "Home page.tsx wires the SDG 17 Collaboration Hub pillar CTA to /sdg-hub and adds a clear User Workspace / Auth CTA while keeping all branding.test.tsx headings and VoltPath branding intact"
    - "@playwright/test is configured in frontend/ and e2e/voltpath.spec.ts passes end-to-end against live uvicorn + next start alongside npm run build, npm run typecheck, and npm run test"
  artifacts:
    - path: "frontend/src/app/layout.tsx"
      provides: "RootLayout wrapped in AuthProvider"
    - path: "frontend/src/components/Navbar.tsx"
      provides: "Updated navigation linking SDG 17 Hub -> /sdg-hub plus auth-aware Dashboard/Admin/Sign In links"
    - path: "frontend/src/app/page.tsx"
      provides: "Home page with SDG 17 Hub -> /sdg-hub CTA and dashboard/auth entry"
    - path: "frontend/tests/branding.test.tsx"
      provides: "Updated branding & navigation tests covering /sdg-hub and auth navbar states"
    - path: "frontend/playwright.config.ts"
      provides: "Playwright configuration for VoltPath E2E verification"
    - path: "frontend/e2e/voltpath.spec.ts"
      provides: "End-to-end Playwright smoke suite verifying all Phase 1–5 routes, auth flows, and branding"
  key_links:
    - from: "frontend/src/app/layout.tsx"
      to: "frontend/src/context/AuthContext.tsx"
      via: "Wrapping <Navbar /> and <main>{children}</main> inside <AuthProvider>"
    - from: "frontend/src/components/Navbar.tsx"
      to: "/sdg-hub, /auth, /dashboard, /admin"
      via: "Next.js <Link> navigation and useAuth() session controls"
    - from: "frontend/src/app/page.tsx"
      to: "/sdg-hub"
      via: "sdg17-hub pillar href='/sdg-hub' CTA"
---

# Plan 5.09: App-Wide Auth/Navigation Wiring (`layout.tsx`, `Navbar.tsx`, `page.tsx`) & Playwright E2E Verification

## Objective
Wire `AuthProvider`, `/sdg-hub`, `/auth`, `/dashboard`, and `/admin` cleanly into the global Next.js shell (`layout.tsx`, `Navbar.tsx`, `page.tsx`) while preserving every existing `branding.test.tsx` invariant, and establish an end-to-end Playwright E2E smoke test suite covering all VoltPath routes across desktop and mobile viewports.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- frontend/package.json
- frontend/tsconfig.json
- frontend/vitest.config.ts
- frontend/src/app/layout.tsx
- frontend/src/components/Navbar.tsx
- frontend/src/app/page.tsx
- frontend/tests/branding.test.tsx

## Tasks

<task type="auto">
  <name>Wire AuthProvider, /sdg-hub, /auth, /dashboard, and /admin into layout.tsx, Navbar.tsx, page.tsx, and branding.test.tsx</name>
  <files>
    frontend/src/app/layout.tsx
    frontend/src/components/Navbar.tsx
    frontend/src/app/page.tsx
    frontend/tests/branding.test.tsx
  </files>
  <action>
    Integrate all Phase 5 routes into the application shell without breaking any existing navigation labels or branding assertions.

    Steps:
    1. Update `frontend/src/app/layout.tsx`:
       - Import `AuthProvider` from `@/context/AuthContext` and wrap `<Navbar />`, `<main>{children}</main>`, and `<footer>` inside `<AuthProvider>`. Keep `Metadata` title/description strictly `"VoltPath"` and icon `"/VoltPath_Neon_Emblem.png"`.
    2. Update `frontend/src/components/Navbar.tsx`:
       - Keep the exact 5 `NAV_LINKS` labels unchanged (`"Overview"`, `"EV Explorer"`, `"Energy Estimator"`, `"Navigate"`, `"SDG 17 Hub"`), updating `"SDG 17 Hub"` `href` from `"/#sdg17-hub"` to `"/sdg-hub"` and adding `/sdg-hub` active-link highlighting in `isLinkActive`.
       - Read `{ user, isAuthenticated, logout }` from `useAuth()`.
       - Add auth/workspace controls on desktop (`hidden md:flex`) and inside the mobile drawer (`mobile-navigation-menu`):
         - When `!isAuthenticated`: render `<Link href="/auth">Sign In</Link>`.
         - When `isAuthenticated`: render `<Link href="/dashboard">Dashboard</Link>`, plus `<Link href="/admin">Admin</Link>` ONLY when `user?.role === "admin"`, plus user badge (`user.full_name` / `user.role`) and `<button type="button" onClick={logout}>Sign Out</button>`.
    3. Update `frontend/src/app/page.tsx`:
       - Keep all 4 existing `CORE_PILLARS` headings verbatim (`Global EV Provenance Across 8 Categories`, `Physics vs. Real-Data ML Energy Estimation`, `India Static Charger Discovery & 2D/3D Navigation`, `SDG 17 Collaboration Hub`).
       - Add `href: "/sdg-hub"` and `ctaLabel: "Open SDG 17 Collaboration Hub →"` to the `sdg17-hub` pillar card.
       - Update the bottom status banner (currently `"Milestone 1A Foundation Active"`) to reflect the active full VoltPath platform with quick links to `/dashboard` and `/auth` while keeping `"Strict Brand: VoltPath"`.
    4. Update `frontend/tests/branding.test.tsx`:
       - Add assertions confirming `"SDG 17 Hub"` points to `"/sdg-hub"`, `HomePage` links to `"/sdg-hub"`, and `Navbar` displays `"Sign In"` for guests and `"Dashboard"` / `"Admin"` when wrapped in an authenticated `AuthProvider` — while keeping all existing tests green!

    AVOID: Renaming `"Overview"`, `"EV Explorer"`, `"Energy Estimator"`, `"Navigate"`, or `"SDG 17 Hub"` in `NAV_LINKS`; AVOID `"VoltPath AI"` anywhere.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `layout.tsx`, `Navbar.tsx`, and `page.tsx` wire all Phase 5 routes cleanly, and `branding.test.tsx` plus all Vitest tests pass.
  </done>
</task>

<task type="auto">
  <name>Install @playwright/test, write E2E smoke suite across all routes, and run Vitest + Playwright verification</name>
  <files>
    frontend/package.json
    frontend/package-lock.json
    frontend/playwright.config.ts
    frontend/e2e/voltpath.spec.ts
  </files>
  <action>
    Add Playwright E2E verification covering desktop and mobile rendering, public routes, auth registration/dashboard flow, SDG 17 Hub filtering, and admin role protection.

    Steps:
    1. Inside `frontend/`, install `@playwright/test` (`npm install -D @playwright/test`), add `"test:e2e": "playwright test"` script to `frontend/package.json`, and install headless Chromium (`npx playwright install chromium`).
    2. Create `frontend/playwright.config.ts`:
       - Target `testDir: "./e2e"`, `use: { baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:3097", headless: true }`, with desktop (`1280x800`) and mobile (`390x844`) checks or project setup. Ensure `vitest.config.ts` (`include: ["tests/**/*.test.tsx"]`) does not pick up `e2e/*.spec.ts` and `tsconfig.json` compiles `e2e/voltpath.spec.ts` cleanly.
    3. Create `frontend/e2e/voltpath.spec.ts`:
       - Smoke-test public routes `/`, `/vehicles`, `/estimate`, `/navigate`, `/sdg-hub`, `/auth` at both desktop and mobile viewports: assert HTTP `200`, visible `VoltPath` branding + `VoltPath_Neon_Emblem.png` (`naturalWidth > 0`), zero `"VoltPath AI"`, zero uncaught page errors, and live data from backend (`/vehicles` renders EVs, `/sdg-hub` renders SDG 17 partners).
       - Test interactive User Auth + Dashboard flow against live FastAPI backend: register a unique timestamped `e2e-driver-<ts>@voltpath.dev` account via `/register`, redirect to `/dashboard`, add a catalog EV to Garage, log a journey, verify Dashboard analytics render without console errors, then verify `/admin` shows the `403` / Admin Access Required guard to that `user` account!
    4. Run `npm run test` (with `NEXT_PUBLIC_API_URL` unset so Vitest tests expecting `localhost:8000` stay green), then set `$env:NEXT_PUBLIC_API_URL = "http://127.0.0.1:8016"` BEFORE running `npm run build` -> `npm run typecheck` inside `frontend/` (Next.js inlines `NEXT_PUBLIC_*` at build time), set `$env:CORS_ORIGINS = "http://127.0.0.1:3097,http://localhost:3097,http://localhost:3000,http://127.0.0.1:3000"` for `uvicorn`, start temporary isolated `uvicorn` (using a temp SQLite DB in `$env:TEMP` migrated to `0004` + seeded with EV/Station/SDG seeds so `voltpath.db` stays clean!) + `next start` on ports `8016` / `3097` (polling both ports for HTTP 200), execute `npx playwright test`, and clear `Env:NEXT_PUBLIC_API_URL` & `Env:CORS_ORIGINS` in `finally`.

    AVOID: Polluting `backend/voltpath.db` with temporary E2E test user registrations (point the temporary `uvicorn` process to a temp SQLite copy or temp DB in `$env:TEMP` migrated to `0004` and seeded!).
  </action>
  <verify>
    $pyExe = (Resolve-Path "backend\.venv\Scripts\python.exe").Path; $e2eDb = Join-Path $env:TEMP "voltpath_e2e.db"; if (Test-Path $e2eDb) { Remove-Item $e2eDb -Force }; $env:DATABASE_URL = "sqlite:///" + ($e2eDb -replace '\\','/'); Push-Location backend; try { & $pyExe -m alembic upgrade head ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; & $pyExe -m app.seeds.ev_seed_loader ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; & $pyExe -m app.seeds.station_seed_loader ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; & $pyExe -m app.seeds.sdg_seed_loader ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }; Remove-Item Env:NEXT_PUBLIC_API_URL -ErrorAction SilentlyContinue; Push-Location frontend; try { npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $env:NEXT_PUBLIC_API_URL = "http://127.0.0.1:8016"; npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }; $env:CORS_ORIGINS = "http://127.0.0.1:3097,http://localhost:3097,http://localhost:3000,http://127.0.0.1:3000"; $be = $null; $fe = $null; try { $be = Start-Process -FilePath $pyExe -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8016" -WorkingDirectory "backend" -PassThru -WindowStyle Hidden; $fe = Start-Process -FilePath "node" -ArgumentList ".\node_modules\next\dist\bin\next","start","-H","127.0.0.1","-p","3097" -WorkingDirectory "frontend" -PassThru -WindowStyle Hidden; $ready = $false; for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 400; try { $r1 = Invoke-WebRequest -Uri "http://127.0.0.1:8016/health" -UseBasicParsing -TimeoutSec 2; $r2 = Invoke-WebRequest -Uri "http://127.0.0.1:3097/" -UseBasicParsing -TimeoutSec 2; if ($r1.StatusCode -eq 200 -and $r2.StatusCode -eq 200) { $ready = $true; break } } catch {} }; if (-not $ready) { throw "E2E servers did not become ready" }; Push-Location frontend; try { $env:E2E_BASE_URL = "http://127.0.0.1:3097"; npx playwright test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location } } finally { if ($be -and -not $be.HasExited) { Stop-Process -Id $be.Id -Force }; if ($fe -and -not $fe.HasExited) { Stop-Process -Id $fe.Id -Force }; Remove-Item Env:NEXT_PUBLIC_API_URL -ErrorAction SilentlyContinue; Remove-Item Env:CORS_ORIGINS -ErrorAction SilentlyContinue; Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue; Remove-Item Env:E2E_BASE_URL -ErrorAction SilentlyContinue; if (Test-Path $e2eDb) { Remove-Item $e2eDb -Force } }
  </verify>
  <done>
    `npm run build`, `npm run typecheck`, all Vitest unit tests, and Playwright E2E tests pass against live `uvicorn` + `next start` across all Phase 1–5 routes.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `RootLayout` wraps the app in `<AuthProvider>` and `Navbar.tsx` + `page.tsx` wire `/sdg-hub`, `/auth`, `/dashboard`, and `/admin` without breaking `branding.test.tsx`
- [ ] Playwright E2E smoke suite verifies desktop/mobile routes, auth + garage/journey creation, admin RBAC guard, and strict `VoltPath` branding
- [ ] `npm run build`, `npm run typecheck`, `npm run test`, and `npx playwright test` all pass

## Success Criteria
- [ ] All frontend unit & E2E tests pass with zero regressions
- [ ] `VoltPath` branding and `VoltPath_Neon_Emblem.png` render cleanly on every page
