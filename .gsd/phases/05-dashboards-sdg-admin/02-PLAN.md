---
phase: 5
plan: 02
wave: 1
depends_on: []
files_modified:
  - frontend/src/types/auth.ts
  - frontend/src/lib/authApi.ts
  - frontend/src/context/AuthContext.tsx
  - frontend/src/components/auth/AuthView.tsx
  - frontend/src/app/auth/page.tsx
  - frontend/src/app/login/page.tsx
  - frontend/src/app/register/page.tsx
  - frontend/tests/auth.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Typed auth API helpers call POST /auth/register, POST /auth/login, and GET /auth/me via getApiBaseUrl() and ApiError without fabricating tokens or exposing admin self-registration"
    - "AuthContext persists JWT in localStorage safely (SSR-guarded), rehydrates session via GET /auth/me on mount (clearing invalid/expired 401/403 tokens), and provides a safe guest fallback in useAuth() when components render outside AuthProvider"
    - "/auth, /login, and /register Next.js App Router pages render AuthView wrapped in Suspense, supporting Sign In and Register (user or partner role only) with VoltPath branding"
    - "npm run build, npm run typecheck, and frontend/tests/auth.test.tsx pass cleanly"
  artifacts:
    - path: "frontend/src/types/auth.ts"
      provides: "TypeScript types for UserRole, UserProfile, TokenResponse, LoginPayload, RegisterPayload"
    - path: "frontend/src/lib/authApi.ts"
      provides: "Authenticated fetch helpers (loginUser, registerUser, fetchCurrentUser, buildAuthHeaders)"
    - path: "frontend/src/context/AuthContext.tsx"
      provides: "AuthProvider context and safe useAuth hook"
    - path: "frontend/src/components/auth/AuthView.tsx"
      provides: "Interactive Sign In and Registration form with ?next= redirect support"
    - path: "frontend/src/app/auth/page.tsx"
      provides: "Unified /auth page wrapped in Suspense"
    - path: "frontend/src/app/login/page.tsx"
      provides: "Direct /login route rendering AuthView in login mode"
    - path: "frontend/src/app/register/page.tsx"
      provides: "Direct /register route rendering AuthView in register mode"
    - path: "frontend/tests/auth.test.tsx"
      provides: "Vitest tests for AuthContext hydration, login/register flows, invalid token cleanup, and strict VoltPath branding"
  key_links:
    - from: "frontend/src/context/AuthContext.tsx"
      to: "frontend/src/lib/authApi.ts"
      via: "Calling loginUser, registerUser, and fetchCurrentUser against FastAPI /auth/* endpoints"
    - from: "frontend/src/components/auth/AuthView.tsx"
      to: "frontend/src/context/AuthContext.tsx"
      via: "Using useAuth().login and useAuth().register with redirect handling"
---

# Plan 5.02: Milestone 5A (Part 1) — Frontend Auth Context, `authApi.ts`, and `/auth`, `/login`, `/register` Pages

## Objective
Build the frontend authentication foundation (`types/auth.ts`, `lib/authApi.ts`, `AuthContext.tsx`) and user-facing Sign In / Registration routes (`/auth`, `/login`, `/register`) matching the existing backend `/auth/register`, `/auth/login`, and `/auth/me` JWT API so users and SDG 17 partners can authenticate across VoltPath.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- backend/app/api/v1/auth.py
- backend/app/schemas/auth.py
- frontend/src/lib/vehiclesApi.ts
- frontend/src/app/layout.tsx
- frontend/tests/branding.test.tsx

## Tasks

<task type="auto">
  <name>Create frontend auth TypeScript types, authApi client, and AuthContext provider</name>
  <files>
    frontend/src/types/auth.ts
    frontend/src/lib/authApi.ts
    frontend/src/context/AuthContext.tsx
  </files>
  <action>
    Create strongly typed auth models, HTTP wrappers, and React Context session state.

    Steps:
    1. Create `frontend/src/types/auth.ts`:
       - `UserRole = "user" | "partner" | "admin"`
       - `SelfRegisterRole = "user" | "partner"`
       - `UserProfile`: `{ id: number; email: string; full_name: string; role: UserRole; is_active: boolean; created_at: string }`
       - `TokenResponse`: `{ access_token: string; token_type: string; user: UserProfile }`
       - `LoginPayload`: `{ email: string; password: string }`
       - `RegisterPayload`: `{ email: string; password: string; full_name: string; role: SelfRegisterRole }`
    2. Create `frontend/src/lib/authApi.ts`:
       - Reuse `ApiError` and `getApiBaseUrl` from `@/lib/vehiclesApi`.
       - Export `buildAuthHeaders(token?: string | null): Record<string, string>` helper so dashboard, SDG, report, and admin API clients can share identical `Authorization: Bearer ...` header construction.
       - Implement `registerUser(payload: RegisterPayload, signal?: AbortSignal): Promise<TokenResponse>` calling `POST /auth/register`.
       - Implement `loginUser(payload: LoginPayload, signal?: AbortSignal): Promise<TokenResponse>` calling `POST /auth/login`.
       - Implement `fetchCurrentUser(token: string, signal?: AbortSignal): Promise<UserProfile>` calling `GET /auth/me` with Bearer token.
    3. Create `frontend/src/context/AuthContext.tsx` (`"use client"`):
       - Use storage key `AUTH_TOKEN_STORAGE_KEY = "voltpath_access_token"`.
       - Guard all `window.localStorage` reads/writes behind `typeof window !== "undefined"` for Next.js SSR safety.
       - On mount, read saved token; if present, call `fetchCurrentUser(token)` to hydrate `user`. If `fetchCurrentUser` throws `ApiError` with status `401` or `403`, remove the invalid token from `localStorage` and reset `token = null, user = null`.
       - Expose `AuthContextValue`: `{ user, token, isLoading, isAuthenticated: Boolean(user && token), authError, login, register, logout, refreshUser }`.
       - IMPORTANT: Implement `useAuth()` with a safe guest fallback when `AuthContext` is not mounted above the component (returning `{ user: null, token: null, isLoading: false, isAuthenticated: false, authError: null, login: async () => ..., register: async () => ..., logout: () => {}, refreshUser: async () => null }`) rather than throwing!

    AVOID: Throwing an Error inside `useAuth()` when `AuthContext` is absent, because existing unit tests (such as `frontend/tests/branding.test.tsx`) render `<Navbar />` standalone without wrapping it in `<AuthProvider>`.
    AVOID: Storing plaintext passwords in React state after submission or caching user roles without validating against `/auth/me`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `types/auth.ts`, `lib/authApi.ts`, and `context/AuthContext.tsx` compile cleanly (`npm run build` followed by `npm run typecheck` exit `0`) and handle token storage, rehydration, and standalone fallback safely.
  </done>
</task>

<task type="auto">
  <name>Build AuthView component and /auth, /login, and /register App Router pages</name>
  <files>
    frontend/src/components/auth/AuthView.tsx
    frontend/src/app/auth/page.tsx
    frontend/src/app/login/page.tsx
    frontend/src/app/register/page.tsx
  </files>
  <action>
    Build a polished, accessible VoltPath Sign In & Registration experience matching the dark cyan/slate aesthetic of `/vehicles`, `/estimate`, and `/navigate`.

    Steps:
    1. Create `frontend/src/components/auth/AuthView.tsx` (`"use client"`):
       - Props: `initialMode?: "login" | "register"`.
       - Read `useSearchParams()` for optional `mode=login|register` and `next` redirect target (validate `next` starts with `"/"` and not `"//"` to prevent open redirects; default to `"/dashboard"`).
       - Render official VoltPath branding (`/VoltPath_Neon_Emblem.png`, strict `VoltPath` label — never `VoltPath AI`).
       - Provide tab toggle between **Sign In** and **Create Account**:
         - Sign In fields: Email, Password, Submit button `"Sign In to VoltPath"`.
         - Register fields: Full Name, Email, Password (min 8 chars client check matching backend `Field(min_length=8)`), Account Role radio/select with strictly two options: `"EV Driver / Fleet User"` (`"user"`) and `"SDG 17 Partner / Researcher"` (`"partner"`), plus a short note that Admin accounts are provisioned via CLI/platform governance (never render `"admin"` as a registration option).
       - Display clean accessible error alerts (`role="alert"`) when `ApiError` occurs (e.g., `401 Invalid email or password`, `409 An account with this email already exists`).
       - If already authenticated, display current user status card (`user.full_name`, `user.email`, `user.role`) with quick buttons to `/dashboard`, `/sdg-hub`, `/admin` (when `user.role === "admin"`), and `"Sign Out"`.
       - On successful login/register, navigate via `router.push(safeNextPath)`.
    2. Create `frontend/src/app/auth/page.tsx`, `frontend/src/app/login/page.tsx`, and `frontend/src/app/register/page.tsx`:
       - Wrap `<AuthView />` inside `<Suspense>` (required by Next.js 15 App Router when using `useSearchParams()`), wrapped with `<AuthProvider>` locally only if needed OR rely on root layout once wired (even cleaner: `<AuthProvider>` in `layout.tsx` later; in `auth/page.tsx` wait — during Wave 1 `layout.tsx` is not modified yet! So make `AuthView` work cleanly under `<AuthProvider>` in tests and let `page.tsx` render `<AuthView />` cleanly — note `Plan 5.09` wires `AuthProvider` into `layout.tsx`!).
    3. Run `npm run build` BEFORE `npm run typecheck` inside `frontend/`.

    AVOID: Offering `"admin"` in the registration role selector; AVOID unvalidated external URLs in `?next=` redirect; AVOID calling `useSearchParams()` outside `<Suspense>`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `/auth`, `/login`, and `/register` routes build cleanly in Next.js 15 (`npm run build` followed by `npm run typecheck` exit `0`).
  </done>
</task>

<task type="auto">
  <name>Write Vitest suite for AuthContext and AuthView and verify all frontend tests pass</name>
  <files>
    frontend/tests/auth.test.tsx
  </files>
  <action>
    Write comprehensive Vitest + React Testing Library tests in `frontend/tests/auth.test.tsx` verifying authentication flows, token hydration, error handling, and strict VoltPath branding.

    Steps:
    1. Create `frontend/tests/auth.test.tsx`:
       - Mock `next/navigation` (`useRouter`, `useSearchParams`) cleanly in `vi.mock("next/navigation", ...)`.
       - Mock `authApi` (`loginUser`, `registerUser`, `fetchCurrentUser`).
       - Test 1 (**Initial hydration & expired token cleanup**): pre-populate `localStorage.setItem("voltpath_access_token", "expired-jwt")`, mock `fetchCurrentUser` rejecting with `new ApiError(401, "Invalid or expired authentication token")`, verify token is cleared from `localStorage` and Sign In form renders cleanly.
       - Test 2 (**Sign In flow & safe redirect**): submit email + password, verify `loginUser` called, token stored in `localStorage`, and `router.push("/dashboard")` called.
       - Test 3 (**Registration flow & no admin self-assignment**): switch to Create Account tab, verify role options contain `"user"` and `"partner"` and NEVER `"admin"`, register as `"partner"`, verify `registerUser` called with `role: "partner"`, and verify API error alert renders cleanly on `409 Conflict`.
       - Test 4 (**Strict VoltPath branding**): assert `VoltPath` emblem renders and `"VoltPath AI"` never appears.
    2. Run `npm run build` -> `npm run typecheck` -> `npm run test` inside `frontend/`.

    AVOID: Running `npm run typecheck` before `npm run build`.
  </action>
  <verify>
    Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `frontend/tests/auth.test.tsx` and all existing Vitest tests pass alongside `npm run build` and `npm run typecheck`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `AuthContext.tsx` handles JWT persistence, `/auth/me` rehydration, expired token cleanup, and safe guest fallback when used outside `AuthProvider`
- [ ] `/auth`, `/login`, and `/register` pages compile and allow `user` and `partner` sign-in/registration (never `admin`)
- [ ] `npm run build`, `npm run typecheck`, and `npm run test` all pass

## Success Criteria
- [ ] `npm run build` executes before `npm run typecheck`, both exiting `0`
- [ ] `frontend/tests/auth.test.tsx` passes with zero regressions in existing suites
