---
phase: 5
plan: 10
wave: 7
depends_on: ["09"]
files_modified:
  - README.md
  - docs/ARCHITECTURE.md
  - frontend/.env.example
  - backend/.env.example
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "README.md provides clear, beginner-friendly setup instructions including Windows PowerShell commands, virtual environment activation, Alembic migrations, EV/Station/SDG seed commands, admin bootstrap CLI, API keys/policies, and test commands"
    - "docs/ARCHITECTURE.md accurately documents VoltPath's 10-module full-stack architecture, database tables (0001–0004), SQLite/PostgreSQL portability, strict Physics vs. Real-Data ML separation (gsoh/VED vs eVED license caveats), decoupled routing & static-vs-live charger separation, and role/ownership boundaries"
    - "frontend/.env.example and backend/.env.example document all required and optional environment variables accurately"
    - "Final end-to-end verification passes: alembic current/check (0004 head), full pytest, app.openapi()['paths'], npm run build, npm run typecheck, npm run test, VoltPath_Neon_Emblem.png SHA-256 integrity, and zero 'VoltPath AI' branding leaks"
  artifacts:
    - path: "README.md"
      provides: "Beginner-friendly VoltPath setup, Windows PowerShell workflow, API policy, ML integrity, and testing guide"
    - path: "docs/ARCHITECTURE.md"
      provides: "Technical architecture, database schema, security/RBAC model, ML provenance, and deployment notes"
    - path: "frontend/.env.example"
      provides: "Example frontend environment variables (NEXT_PUBLIC_API_URL, NEXT_PUBLIC_MAPLIBRE_STYLE_URL)"
    - path: "backend/.env.example"
      provides: "Updated backend environment variables including routing, geocoding, and OpenChargeMap settings"
  key_links:
    - from: "README.md"
      to: "backend/.env.example & frontend/.env.example"
      via: "Step-by-step Windows PowerShell copy/configure instructions matching actual env variable names in config.py and frontend"
    - from: "docs/ARCHITECTURE.md"
      to: "backend/app/models/ & backend/app/main.py"
      via: "Accurate module, table, and API route documentation reflecting verified codebase state"
---

# Plan 5.10: Beginner-Friendly Documentation (`README.md`, `docs/ARCHITECTURE.md`, `.env.example`) & Final Full-Stack Verification

## Objective
Write clear, beginner-friendly project documentation (`README.md`, `docs/ARCHITECTURE.md`, `frontend/.env.example`, and updated `backend/.env.example`) covering Windows PowerShell commands, external API policies, real-data ML integrity, and testing, then perform the final comprehensive end-to-end verification across the entire VoltPath repository.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/.env.example
- backend/app/core/config.py
- backend/app/main.py
- frontend/package.json
- backend/requirements.txt

## Tasks

<task type="auto">
  <name>Write beginner-friendly README.md and align backend/.env.example and frontend/.env.example</name>
  <files>
    README.md
    backend/.env.example
    frontend/.env.example
  </files>
  <action>
    Author beginner-friendly setup and operations documentation tailored for Windows PowerShell (plus cross-platform clarity) and ensure `.env.example` files list every supported config setting.

    Steps:
    1. Update `backend/.env.example` to include optional routing/geocoding/OCM policy variables from `backend/app/core/config.py` (`OSRM_BASE_URL`, `ORS_BASE_URL`, `ORS_API_KEY`, `NOMINATIM_BASE_URL`, `OCM_BASE_URL`, `OCM_API_KEY`, `HTTP_USER_AGENT`) with safe placeholder comments.
    2. Create `frontend/.env.example` documenting `NEXT_PUBLIC_API_URL=http://localhost:8000` and optional `NEXT_PUBLIC_MAPLIBRE_STYLE_URL=`.
    3. Create root `README.md` strictly branded as **VoltPath** (never `VoltPath AI`) with beginner-friendly sections:
       - Overview & Core Principles (zero invented EV specs, Physics vs. Real-Data ML separation, static-vs-live charger honesty, CC0/CC-BY 3D category fallbacks).
       - Official Logo Policy (`VoltPath_Neon_Emblem.png` preserved untouched at root and copied to `frontend/public/VoltPath_Neon_Emblem.png`).
       - Prerequisites (Python 3.11+, Node.js 20+, PostgreSQL optional).
       - **Windows PowerShell Quickstart**:
         - Backend: `cd backend`, `python -m venv .venv`, `.\.venv\Scripts\python.exe -m pip install -r requirements.txt` (noting that invoking `.\.venv\Scripts\python.exe` directly avoids Windows PowerShell `Restricted` execution policy blocks on `Activate.ps1`), `Copy-Item .env.example .env`, `.\.venv\Scripts\python.exe -m alembic upgrade head`, seed commands (`.\.venv\Scripts\python.exe -m app.seeds.ev_seed_loader`, `station_seed_loader`, `sdg_seed_loader`), creating a local Admin account (`.\.venv\Scripts\python.exe -m app.seeds.create_admin --email ... --password ... --full-name ...`), and starting FastAPI (`.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000`).
         - Frontend: `cd frontend`, `npm install`, `Copy-Item .env.example .env.local`, `npm run dev`.
       - External API Policies & Attribution (OSM tiles, Nominatim 1 req/sec + caching, OSRM demo vs self-hosted Docker, ORS key, OpenChargeMap CC BY 4.0, Open-Elevation, Open-Meteo non-commercial note).
       - Real-World ML Training & Licensing (`gsoh/VED` Apache 2.0 vs `zhangsl2013/eVED` Bitbucket/OSM/Google Maps ToS caution, category coverage gaps).
       - Running Automated Tests (Windows PowerShell commands for `pytest`, `alembic check`, `npm run build`, `npm run typecheck`, `npm run test`, `npm run test:e2e`).

    AVOID: Using `VoltPath AI` anywhere; AVOID citing fabricated commands, non-existent scripts, or unverified env var names (cross-check every variable against `config.py` and `frontend/src/`).
  </action>
  <verify>
    $hits = Select-String -Path "README.md","backend\.env.example","frontend\.env.example" -Pattern "VoltPath\s*AI"; if ($hits) { throw "VoltPath AI found in docs" }; foreach ($p in @("README.md","backend\.env.example","frontend\.env.example")) { if (-not (Test-Path $p)) { throw "Missing $p" } }; Write-Output "DOCS_ENV_OK"
  </verify>
  <done>
    `README.md`, `backend/.env.example`, and `frontend/.env.example` exist, accurately reflect codebase variables/commands, and contain zero `"VoltPath AI"` references.
  </done>
</task>

<task type="auto">
  <name>Write docs/ARCHITECTURE.md and run final full-stack verification (Alembic, pytest, OpenAPI, frontend build/typecheck/vitest, emblem & branding)</name>
  <files>
    docs/ARCHITECTURE.md
  </files>
  <action>
    Write concise, accurate technical architecture documentation in `docs/ARCHITECTURE.md` and run the complete Phase 1–5 verification suite.

    Steps:
    1. Create `docs/ARCHITECTURE.md`:
       - System diagram & module boundaries (`frontend/` Next.js 15 App Router + MapLibre GL JS + Three.js; `backend/` FastAPI + SQLAlchemy 2.0 + Alembic + scikit-learn).
       - Database Schema & Migration History (`0001`–`0004`, 12 tables across SQLite dev and PostgreSQL/Supabase prod).
       - Auth & RBAC Matrix (`user`, `partner`, `admin`; ownership checks on `/api/v1/dashboard/*` & `/api/v1/sdg/*`; strict `require_roles("admin")` on `/api/v1/admin/*`; `403` admin self-registration block).
       - Physics Calculator vs. Empirical ML Pipeline (`energy_physics.py`, `battery_estimator.py`, `ml_predictor.py`, `train_ved_energy_model.py`, `synthetic_test_fixture` production isolation).
       - Decoupled Routing, Static-vs-Live Charger Separation, and 3D Vehicle Fallback Architecture.
       - Production Deployment Checklist (self-hosted OSRM/ORS/Nominatim/tiles, PostgreSQL `DATABASE_URL`, strong `SECRET_KEY`).
    2. Run comprehensive final verification across the entire workspace:
       - Backend: `alembic current` (`0004 (head)`), `alembic check`, `app.openapi()['paths']` covering all Phase 1–5 endpoints, `.\.venv\Scripts\python.exe -m pytest tests -v`.
       - Frontend: `npm run build` BEFORE `npm run typecheck`, then `npm run test`.
       - Integrity & Branding: verify `VoltPath_Neon_Emblem.png` SHA-256 matches `frontend/public/VoltPath_Neon_Emblem.png` byte-for-byte (`1,080,234` bytes) and `Select-String` across `backend/app`, `backend/ml`, `backend/data`, `frontend/src`, `README.md`, and `docs` finds `0` occurrences of `"VoltPath AI"`.

    AVOID: Skipping `npm run build` before `npm run typecheck` or altering `VoltPath_Neon_Emblem.png`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m alembic current ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m alembic check ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -c "import json; from app.main import app; s = app.openapi(); p = set(s['paths'].keys()); expected = {'/health','/auth/register','/auth/login','/auth/me','/api/v1/vehicles','/api/v1/predict/physics','/api/v1/predict/range','/api/v1/predict/ml','/api/v1/predict/models','/api/v1/routes/plan','/api/v1/stations','/api/v1/geocode','/api/v1/dashboard/summary','/api/v1/sdg/partners','/api/v1/reports','/api/v1/admin/overview'}; assert expected.issubset(p), expected - p; assert 'VoltPath AI' not in json.dumps(s); print('FULL_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }; Push-Location frontend; try { npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }; $rootHash = (Get-FileHash "VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; $pubHash = (Get-FileHash "frontend\public\VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; if ($rootHash -ne $pubHash) { throw "Logo hash mismatch" }; $aiHits = Get-ChildItem backend\app,backend\ml,backend\data,frontend\src,README.md,docs -Recurse -File | Select-String -Pattern "VoltPath\s*AI"; if ($aiHits) { throw "Found VoltPath AI leak" }; Write-Output "PHASE5_FINAL_VERIFY_OK"
  </verify>
  <done>
    `docs/ARCHITECTURE.md` is complete, all backend and frontend automated tests pass, `alembic check` is clean at `0004 (head)`, `VoltPath_Neon_Emblem.png` SHA-256 matches byte-for-byte, and zero `"VoltPath AI"` references exist.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `README.md`, `docs/ARCHITECTURE.md`, `backend/.env.example`, and `frontend/.env.example` accurately document Windows PowerShell setup, seeds, admin CLI, external API policies, and ML real-data integrity
- [ ] Full `pytest`, `alembic check` (`0004`), `npm run build`, `npm run typecheck`, `npm run test`, and branding/emblem checks pass end-to-end

## Success Criteria
- [ ] All documentation artifacts exist and reference real verified commands and symbols
- [ ] Full-stack verification exits `0` with zero regressions
