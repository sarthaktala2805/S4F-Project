# ROADMAP.md â€” VoltPath v1.0

> **Current Phase**: Phase 5 Complete (v1.0 Feature Complete — Ready for Git Review)
> **Milestone**: v1.0
> **Source of Truth**: [SPEC.md](file:///d:/S4F-Project/.gsd/SPEC.md)

---

## Must-Haves (from SPEC)
- [x] Reliable full-stack foundation (Next.js + TS + Tailwind, FastAPI, SQLAlchemy + Alembic, JWT auth, automated tests).
- [x] Official logo preserved at `D:\S4F-Project\VoltPath_Neon_Emblem.png` and copied unchanged to `frontend/public/VoltPath_Neon_Emblem.png`.
- [x] Global EV Database (all 8 categories) with per-spec provenance (`verified`, `estimated`, `unknown`, `unavailable`) and zero invented values.
- [x] Strict separation of Physics-Based Energy Calculator vs. Real-Data ML Predictor (honest metrics, category gap disclosure).
- [x] Decoupled backend `RoutingService` (OSRM/ORS + caching) and India-wide Charging Station Finder (static vs. verified live separation).
- [x] Interactive 2D/3D India Map (MapLibre GL JS + OSM) & Three.js 3D Vehicle Navigation (Preview + Live GPS + labeled generic 3D fallback).
- [x] User Dashboard, independent SDG 17 Collaboration Hub, and Admin Dashboard.

---

## Phases & Milestones (12 Beginner-Friendly Milestones)

### Phase 1: Foundation, Auth & Database (Priority: Critical)
**Status**: [x] Complete (Verified 17/17)
**Objective**: Establish modular monorepo, VoltPath branding, database migrations, and role-based authentication before feature work.

- **Milestone 1A â€” Project & Branding Setup** *(Deps: None)*
  - Initialize `frontend/` (Next.js + TS + Tailwind) and `backend/` (FastAPI + SQLAlchemy + Alembic).
  - Preserve `D:\S4F-Project\VoltPath_Neon_Emblem.png` untouched at root; copy it to `frontend/public/VoltPath_Neon_Emblem.png` without renaming, modifying, or deleting the original.
  - *Acceptance*: Both servers start locally; `/health` returns `200 OK`; header renders `VoltPath_Neon_Emblem.png`.
  - *Check*: `pytest` health test + `vitest` smoke test pass.
- **Milestone 1B â€” Database Schema & Auth** *(Deps: 1A)*
  - Implement core ORM models (`users`, `vehicles`, `vehicle_spec_provenance`, `charging_stations`), initial Alembic migration (SQLite dev / PostgreSQL ready), and JWT auth (`/auth/register`, `/auth/login`, `/auth/me`) with roles (`user`, `partner`, `admin`).
  - *Requirements*: REQ-23, XC-01, XC-02.
  - *Acceptance*: Users register, log in, and receive role-scoped JWTs.
  - *Check*: `pytest` auth & migration tests pass.

---

### Phase 2: Global EV Database & Data Verification (Priority: High)
**Status**: [x] Complete (Verified 17/17)
**Objective**: Deliver verified global EV catalog across all 8 categories with strict provenance tracking.

- **Milestone 2A â€” Curated Global EV Seed & Provenance** *(Deps: 1B)*
  - Create curated seed JSON across all 8 categories with `source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, and `provenance_status` (`null` for missing values). Build idempotent seed loader.
  - *Requirements*: REQ-01, REQ-02, REQ-03.
  - *Acceptance*: Database seeds cleanly with zero invented values; provenance queryable.
  - *Check*: Seed validation `pytest` verifies schema & provenance fields.
- **Milestone 2B â€” EV Explorer API & UI** *(Deps: 2A)*
  - Build `/api/v1/vehicles` (search, multi-facet filter, compare) and responsive Global EV Explorer & Comparison UI with provenance badges.
  - *Requirements*: REQ-04.
  - *Acceptance*: Users search, filter all 8 categories, inspect citations/status, and compare EVs.
  - *Check*: API integration tests + `vitest` component tests pass.

---

### Phase 3: Physics Calculator, Real-Data ML & Battery Estimator (Priority: Medium-High)
**Status**: [x] Complete (Verified 23/23)
**Objective**: Provide transparent physics energy/battery estimation and honest, real-data-only ML predictions.

- **Milestone 3A â€” Physics-Based Energy & Battery/Range Estimator** *(Deps: 2B)*
  - Implement deterministic longitudinal physics calculator + Battery/SoC/Range estimator (`/api/v1/predict/physics`, `/api/v1/predict/range`), supporting single-leg and round-trip.
  - *Requirements*: REQ-05, REQ-08, REQ-09, REQ-10.
  - *Acceptance*: Outputs `kWh`, `Wh/km`, remaining SoC `%`, remaining km, and factor breakdown labeled `estimated (physics_model)`.
  - *Check*: `pytest` unit tests verify physics equations on boundary cases.
- **Milestone 3B â€” Real-World ML Pipeline & Estimator UI** *(Deps: 3A)*
  - Build offline training/eval pipeline using real-world VED/eVED EV trips (observing Apache 2.0 vs Bitbucket/Google Maps ToS distinctions), log real MAE/RMSE/$R^2$ to `ml_models`, expose `/api/v1/predict/ml` with category-coverage disclosure, and build Estimator UI.
  - *Requirements*: REQ-05, REQ-06, REQ-07, REQ-08.
  - *Acceptance*: ML metrics come strictly from held-out real splits; unsupported categories disclose gap and use Physics Calculator.
  - *Check*: `pytest` ML pipeline & disclosure tests pass.

---

### Phase 4: Decoupled Routing, India Chargers & 2D/3D Navigation (Priority: Medium)
**Status**: [x] Complete (Verified 11/11)
**Objective**: Build policy-compliant, decoupled India routing, charging discovery, and 2D/3D MapLibre + Three.js vehicle navigation.

- **Milestone 4A â€” Decoupled Routing Service & Caching** *(Deps: 3A)*
  - Implement `RoutingProvider` interface (OSRM dev + ORS elevation-capable), response caching, and `/api/v1/routes/plan` comparing Shortest, Fastest, Energy-Efficient, and Balanced routes.
  - *Requirements*: REQ-11, REQ-12, REQ-13, XC-03.
  - *Acceptance*: Route computation is 100% backend-decoupled and returns normalized GeoJSON + energy estimates.
  - *Check*: Mocked & integration `pytest` routing tests pass.
- **Milestone 4B â€” India Charging Station Finder** *(Deps: 4A)*
  - Load curated India-wide static charging station seed data (+ optional OCM sync with CC BY 4.0 attribution), strictly separating static info from `is_live_verified` availability. Build proximity, corridor, and compatibility stop recommender.
  - *Requirements*: REQ-14, REQ-15, REQ-16.
  - *Acceptance*: Stations show static metadata + honest `unknown`/`unavailable` live status; compatible stops suggested along route.
  - *Check*: `pytest` spatial/corridor & compatibility tests pass.
- **Milestone 4C â€” Interactive 2D/3D Map & 3D Vehicle Navigation** *(Deps: 4B)*
  - Build MapLibre GL JS (2D/3D OSM + attribution + cached geocoding) and Three.js 3D vehicle layer (CC0/CC-BY `.glb` + clearly labeled generic category fallback) supporting Route Preview and Live GPS (`watchPosition`) modes.
  - *Requirements*: REQ-17, REQ-18, REQ-19, REQ-20, REQ-21, REQ-22.
  - *Acceptance*: Smooth 2D/3D toggle, route preview playback, live GPS updates without API polling, clear generic fallback label.
  - *Check*: `vitest` unit tests + Playwright E2E smoke test on `/navigate`.

---

### Phase 5: Dashboards, SDG 17 Hub, Admin & Polish (Priority: Standard)
**Status**: [x] Complete (All 10 plans verified; 0 codebase gaps)
**Objective**: Complete user workspace, independent SDG 17 hub, admin governance, and end-to-end documentation.

- **Milestone 5A â€” User Dashboard** *(Deps: 4C)*
  - Implement garage EVs, saved routes, logged journeys, and personal energy analytics charts.
  - *Requirements*: REQ-24.
  - *Acceptance*: Authenticated users manage garage EVs, routes, and view analytics.
  - *Check*: `pytest` + `vitest` tests pass.
- **Milestone 5B â€” SDG 17 Collaboration Hub (Independent Track)** *(Deps: **1B only** â€” can run in parallel with Phases 2â€“4 or 5A; does **not** depend on 4C)*
  - Build partner directory and collaboration request workflows across EV manufacturers, charging providers, universities, researchers, and renewable energy orgs.
  - *Requirements*: REQ-25, REQ-26.
  - *Acceptance*: Partners and researchers publish and filter initiatives by sector and SDG 17 focus.
  - *Check*: `pytest` CRUD/filter tests + `vitest` UI tests pass.
- **Milestone 5C â€” Admin Dashboard, E2E Verification & Docs** *(Deps: 5A, 5B)*
  - Build role-protected Admin Console (EVs, stations, users, reports, dataset provenance, real ML metrics), run full responsive QA, and write beginner-friendly setup/architecture docs.
  - *Requirements*: REQ-27, REQ-28.
  - *Acceptance*: Admins manage records/reports and inspect real ML metrics; full test suite passes.
  - *Check*: Full `pytest`, `vitest`, and Playwright verification pass.
