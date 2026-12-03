---
phase: 1
plan: 01
wave: 1
depends_on: []
files_modified:
  - .gitignore
  - backend/requirements.txt
  - backend/.env.example
  - backend/pyproject.toml
  - backend/app/core/config.py
  - backend/app/db/base.py
  - backend/app/db/session.py
  - backend/app/main.py
  - backend/tests/test_health.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Backend Python virtual environment installs all FastAPI, SQLAlchemy, Alembic, Auth, and pytest dependencies without compilation errors on Windows"
    - "FastAPI app starts locally via Uvicorn and GET /health returns HTTP 200 with JSON identifying service 'VoltPath' (never 'VoltPath AI')"
    - "Database engine supports SQLite for local dev (with foreign keys enabled) and PostgreSQL URLs for staging/production"
    - "pytest health and config suite runs against the real FastAPI app and passes"
  artifacts:
    - path: "backend/requirements.txt"
      provides: "Pinned backend runtime and test dependencies"
    - path: "backend/app/core/config.py"
      provides: "Environment-backed Settings with DATABASE_URL, SECRET_KEY, CORS_ORIGINS, and APP_NAME='VoltPath'"
    - path: "backend/app/db/base.py"
      provides: "SQLAlchemy 2.0 DeclarativeBase"
    - path: "backend/app/db/session.py"
      provides: "Portable SQLAlchemy engine, SessionLocal, and get_db dependency"
    - path: "backend/app/main.py"
      provides: "FastAPI application with CORS middleware and GET /health"
    - path: "backend/tests/test_health.py"
      provides: "Smoke and integration tests for /health and config portability"
  key_links:
    - from: "backend/app/main.py"
      to: "backend/app/core/config.py"
      via: "get_settings() configuring FastAPI title, CORS origins, and health payload"
    - from: "backend/app/db/session.py"
      to: "backend/app/core/config.py"
      via: "settings.normalized_database_url configuring SQLAlchemy create_engine"
---

# Plan 1.01: Backend Foundation, Portable DB Config & Health Smoke Tests

## Objective
Initialize the `backend/` FastAPI service, environment configuration, SQLAlchemy database engine layer (SQLite dev / PostgreSQL ready), `/health` endpoint, and `pytest` smoke tests for Milestone 1A. This establishes the clean modular Python foundation required before adding ORM models, Alembic migrations, and JWT auth in Milestone 1B.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- .gsd/ROADMAP.md

## Tasks

<task type="auto">
  <name>Initialize backend manifests, root .gitignore, and Windows Python virtualenv</name>
  <files>
    .gitignore
    backend/requirements.txt
    backend/.env.example
    backend/pyproject.toml
  </files>
  <action>
    Create the repository `.gitignore` and backend dependency/config manifests, then create and populate `backend/.venv`.

    Steps:
    1. Create `.gitignore` at repo root ignoring Python artifacts (`__pycache__/`, `*.py[cod]`, `.venv/`, `*.db`, `*.sqlite3`, `.pytest_cache/`), Node/Next artifacts (`node_modules/`, `.next/`, `out/`, `dist/`), and secret env files (`.env`, `.env.local`), while explicitly ensuring `VoltPath_Neon_Emblem.png` and `.env.example` are NOT ignored.
    2. Create `backend/requirements.txt` containing:
       - `fastapi>=0.115.0,<1.0.0`
       - `uvicorn[standard]>=0.30.0,<1.0.0`
       - `sqlalchemy>=2.0.30,<3.0.0`
       - `alembic>=1.13.0,<2.0.0`
       - `pydantic>=2.7.0,<3.0.0`
       - `pydantic-settings>=2.3.0,<3.0.0`
       - `email-validator>=2.1.0,<3.0.0`
       - `httpx>=0.27.0,<1.0.0`
       - `PyJWT>=2.9.0,<3.0.0`
       - `pwdlib[argon2]>=0.2.1,<1.0.0`
       - `psycopg[binary]>=3.2.0,<4.0.0`
       - `pytest>=8.0.0,<9.0.0`
    3. Create `backend/.env.example` with documented defaults:
       - `APP_NAME=VoltPath`
       - `ENVIRONMENT=development`
       - `DATABASE_URL=sqlite:///./voltpath.db`
       - `SECRET_KEY=change-this-to-a-long-random-secret-in-production`
       - `ALGORITHM=HS256`
       - `ACCESS_TOKEN_EXPIRE_MINUTES=60`
       - `CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`
    4. Create `backend/pyproject.toml` configuring `[tool.pytest.ini_options]` with `pythonpath = ["."]` and `testpaths = ["tests"]`.
    5. Create `backend/.venv` using Python 3.14 (`python -m venv backend\.venv`) and install `backend/requirements.txt` via `.\backend\.venv\Scripts\python.exe -m pip install --upgrade pip` and `pip install -r backend\requirements.txt`.

    AVOID: Using `passlib` (broken on Python 3.13/3.14 due to PEP 594 removal of the `crypt` module) or unmaintained `python-jose`.
    AVOID: Calling `Activate.ps1` in PowerShell scripts because default Windows PowerShell 5.1 `Restricted` execution policy blocks `.ps1` activation scripts; always invoke `.\backend\.venv\Scripts\python.exe` directly.
    USE: `pwdlib[argon2]` (`PasswordHash.recommended()`) and `PyJWT` (`jwt`) for Python 3.14 compatibility, plus `psycopg[binary]` (`cp314` wheel) for PostgreSQL portability.
  </action>
  <verify>
    .\backend\.venv\Scripts\python.exe -c "import fastapi, sqlalchemy, alembic, pydantic_settings, httpx, jwt, pwdlib, psycopg, pytest; print('DEPS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  </verify>
  <done>
    `.gitignore`, `backend/requirements.txt`, `backend/.env.example`, and `backend/pyproject.toml` exist, and all listed packages import cleanly inside `backend/.venv`.
  </done>
</task>

<task type="auto">
  <name>Implement backend settings and portable SQLAlchemy database session</name>
  <files>
    backend/app/core/config.py
    backend/app/db/base.py
    backend/app/db/session.py
  </files>
  <action>
    Implement environment-driven configuration and portable SQLAlchemy 2.0 base/engine/session wiring.

    Steps:
    1. Create `backend/app/core/config.py` using `pydantic_settings.BaseSettings` (`SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")`) and `NoDecode` for `CORS_ORIGINS`:
       - Fields: `APP_NAME: str = "VoltPath"`, `APP_VERSION: str = "0.1.0"`, `ENVIRONMENT: str = "development"`, `DATABASE_URL: str = "sqlite:///./voltpath.db"`, `SECRET_KEY: str = "voltpath-dev-only-insecure-secret-key-change-me"`, `ALGORITHM: str = "HS256"`, `ACCESS_TOKEN_EXPIRE_MINUTES: int = 60`, `CORS_ORIGINS: Annotated[list[str] | str, NoDecode] = "http://localhost:3000,http://127.0.0.1:3000"`.
       - Add helper property `cors_origin_list` that splits comma-separated strings cleanly (and supports list values) so `.env` values like `CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000` never trigger `pydantic-settings` JSON decode errors.
       - Add property `normalized_database_url` that converts legacy `postgres://` or `postgresql://` (without driver) into `postgresql+psycopg://` while leaving `sqlite:///` and `postgresql+psycopg://` intact.
       - Add `@lru_cache` `get_settings()` factory and module-level `settings = get_settings()`.
    2. Create `backend/app/db/base.py` defining `class Base(DeclarativeBase): pass` with deterministic naming conventions for constraints/indexes (`MetaData(naming_convention=...)`) so Alembic migrations work reliably across SQLite and PostgreSQL.
    3. Create `backend/app/db/session.py`:
       - Build `create_engine_for_url(database_url: str)` passing `connect_args={"check_same_thread": False}` only when `database_url.startswith("sqlite")` and `pool_pre_ping=True` otherwise.
       - Attach a SQLAlchemy `@event.listens_for(engine, "connect")` hook when `engine.dialect.name == "sqlite"` that executes `PRAGMA foreign_keys=ON` so FK and `ON DELETE CASCADE` rules are genuinely enforced in local SQLite dev/tests.
       - Create default `engine`, `SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)`, and `get_db()` generator yielding `db` and closing it in `finally`.

    AVOID: Calling `Base.metadata.create_all()` automatically on import or skipping SQLite `PRAGMA foreign_keys=ON`, because schema creation must be managed by Alembic migrations and SQLite silently ignores FK cascades without the pragma.
    USE: `DeclarativeBase` with explicit `naming_convention` so Alembic autogenerate produces deterministic constraint names on both SQLite and PostgreSQL.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.core.config import Settings; from app.db.session import create_engine_for_url; from sqlalchemy import text; s = Settings(DATABASE_URL='postgresql://u:p@localhost:5432/vp', CORS_ORIGINS='http://localhost:3000,http://127.0.0.1:3000'); assert s.normalized_database_url == 'postgresql+psycopg://u:p@localhost:5432/vp'; assert len(s.cors_origin_list) == 2; eng = create_engine_for_url('sqlite:///:memory:'); conn = eng.connect(); fk = conn.execute(text('PRAGMA foreign_keys')).scalar(); conn.close(); assert fk == 1; print('DB_CONFIG_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `Settings` normalizes PostgreSQL and CORS values, `Base` defines SQLAlchemy 2.0 `DeclarativeBase` with naming conventions, and SQLite engines enforce `PRAGMA foreign_keys=ON`.
  </done>
</task>

<task type="auto">
  <name>Create FastAPI app with /health endpoint and real pytest + live Uvicorn verification</name>
  <files>
    backend/app/main.py
    backend/tests/test_health.py
  </files>
  <action>
    Implement the FastAPI application entrypoint and write smoke tests verifying `/health` and configuration behavior.

    Steps:
    1. Create `backend/app/main.py`:
       - Build `create_app() -> FastAPI` configured with `title=settings.APP_NAME` (`"VoltPath"`), `version=settings.APP_VERSION`, and `CORSMiddleware` using `settings.cors_origin_list`.
       - Register `GET /health` (and `/api/v1/health` alias with `include_in_schema=False`) returning `200 OK` JSON: `{"status": "ok", "service": settings.APP_NAME, "version": settings.APP_VERSION, "environment": settings.ENVIRONMENT}`.
       - Export module-level `app = create_app()`.
    2. Create `backend/tests/test_health.py` testing:
       - `GET /health` returns HTTP `200`, `data["status"] == "ok"`, `data["service"] == "VoltPath"`, and `"VoltPath AI"` does NOT appear anywhere in the response payload or OpenAPI title (`app.title == "VoltPath"`).
       - `GET /api/v1/health` also returns HTTP `200` with `status == "ok"`.
       - `Settings` with `postgresql://...` normalizes to `postgresql+psycopg://...` and `sqlite:///...` stays untouched.
       - `create_engine_for_url("sqlite:///:memory:")` enables `PRAGMA foreign_keys = 1`.
       - `get_db()` yields a functional `Session` able to run `SELECT 1` and closes cleanly.

    AVOID: Tautological tests (e.g. `assert True` or mocking `TestClient`) or naming the service `"VoltPath AI"`.
    USE: FastAPI `TestClient(app)` against the real `create_app()` instance and real in-memory SQLite connection.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests\test_health.py -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } ; $proc = Start-Process -FilePath ".\.venv\Scripts\python.exe" -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8011" -PassThru -WindowStyle Hidden ; try { $ok = $false; for ($i=0; $i -lt 20; $i++) { Start-Sleep -Milliseconds 300; try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:8011/health" -TimeoutSec 2; if ($r.status -eq "ok" -and $r.service -eq "VoltPath") { $ok = $true; break } } catch {} }; if (-not $ok) { throw "Uvicorn /health check failed" }; Write-Output "LIVE_HEALTH_OK" } finally { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force } } } finally { Pop-Location }
  </verify>
  <done>
    `pytest tests\test_health.py` passes all assertions and a real Uvicorn server on port 8011 responds `200 OK` on `/health` with `{"status": "ok", "service": "VoltPath", ...}`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `backend/.venv` installs cleanly on Windows without C-compiler failures
- [ ] `GET /health` returns HTTP `200 OK` with `"service": "VoltPath"` (never `"VoltPath AI"`)
- [ ] Database configuration supports both SQLite (`PRAGMA foreign_keys=ON`) and PostgreSQL (`postgresql+psycopg://`)
- [ ] `pytest` health tests and live Uvicorn check pass

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
