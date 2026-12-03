---
phase: 1
plan: 03
wave: 2
depends_on: ["01"]
files_modified:
  - backend/app/models/__init__.py
  - backend/app/models/user.py
  - backend/app/models/vehicle.py
  - backend/app/models/station.py
  - backend/alembic.ini
  - backend/alembic/env.py
  - backend/alembic/script.py.mako
  - backend/alembic/versions/0001_initial_core_schema.py
  - backend/tests/test_migrations_and_models.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "All 4 core ORM models (users, vehicles, vehicle_spec_provenance, charging_stations) map cleanly to SQLAlchemy 2.0 tables with explicit provenance and static-vs-live separation"
    - "Missing EV specifications remain nullable (never invented defaults), and charging_stations defaults is_live_verified=False and availability_status='unknown'"
    - "Initial Alembic migration 0001 runs upgrade head, downgrade base, upgrade head, and alembic check cleanly on SQLite and generates valid PostgreSQL DDL"
    - "Real pytest tests verify schema columns, foreign key cascades, unique constraints, and PostgreSQL dialect SQL compilation"
  artifacts:
    - path: "backend/app/models/user.py"
      provides: "User ORM model (users table) with roles user | partner | admin"
    - path: "backend/app/models/vehicle.py"
      provides: "Vehicle (vehicles table) and VehicleSpecProvenance (vehicle_spec_provenance table) ORM models"
    - path: "backend/app/models/station.py"
      provides: "ChargingStation ORM model (charging_stations table) separating static metadata from live availability"
    - path: "backend/alembic/env.py"
      provides: "Alembic environment reading settings.normalized_database_url with SQLite batch mode"
    - path: "backend/alembic/versions/0001_initial_core_schema.py"
      provides: "Initial Alembic revision creating all 4 core tables"
    - path: "backend/tests/test_migrations_and_models.py"
      provides: "Integration tests for Alembic migrations, constraints, cascades, and Postgres DDL"
  key_links:
    - from: "backend/app/models/vehicle.py"
      to: "backend/app/models/vehicle.py"
      via: "VehicleSpecProvenance.vehicle_id ForeignKey('vehicles.id', ondelete='CASCADE')"
    - from: "backend/alembic/env.py"
      to: "backend/app/models/__init__.py"
      via: "Imports all models onto Base.metadata for target_metadata"
---

# Plan 1.03: Core SQLAlchemy ORM Models & Initial Alembic Migration

## Objective
Implement the 4 core SQLAlchemy 2.0 ORM models (`users`, `vehicles`, `vehicle_spec_provenance`, `charging_stations`) and the initial portable Alembic migration (SQLite dev / PostgreSQL ready) for Milestone 1B. This guarantees strict data provenance, honest nullability for unverified EV specs, strict separation of static station data vs live availability, and zero model-to-migration drift.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/DECISIONS.md
- .gsd/ROADMAP.md
- backend/app/core/config.py
- backend/app/db/base.py
- backend/app/db/session.py

## Tasks

<task type="auto">
  <name>Implement core SQLAlchemy 2.0 ORM models (users, vehicles, vehicle_spec_provenance, charging_stations)</name>
  <files>
    backend/app/models/__init__.py
    backend/app/models/user.py
    backend/app/models/vehicle.py
    backend/app/models/station.py
  </files>
  <action>
    Implement the 4 core tables specified in SPEC.md Section 7 using SQLAlchemy 2.0 `Mapped` / `mapped_column` typing and cross-database-portable types.

    Steps:
    1. Create `backend/app/models/user.py` (`User`, `__tablename__ = "users"`):
       - `id`: `Integer` primary key (`autoincrement=True`).
       - `email`: `String(255)`, `unique=True`, `index=True`, `nullable=False`.
       - `password_hash`: `String(255)`, `nullable=False`.
       - `full_name`: `String(255)`, `nullable=False`.
       - `role`: `Enum("user", "partner", "admin", name="user_role", native_enum=False)`, `nullable=False`, `default="user"`, `server_default="user"`.
       - `is_active`: `Boolean`, `nullable=False`, `default=True`, `server_default=sa.true()`.
       - `created_at`: `DateTime(timezone=True)`, `nullable=False`, `server_default=sa.func.now()`.
    2. Create `backend/app/models/vehicle.py`:
       - `Vehicle` (`__tablename__ = "vehicles"`):
         - `id` (`Integer` PK), `make` (`String(100)`, indexed, not null), `model` (`String(120)`, indexed, not null), `variant` (`String(120)`, nullable), `model_year` (`Integer`, nullable), `market_country` (`String(100)`, indexed, nullable).
         - `category`: `Enum("car", "two_wheeler", "three_wheeler", "bus", "truck", "van", "pickup", "commercial", name="vehicle_category", native_enum=False)`, indexed, not null.
         - Technical specs (ALL `nullable=True` so missing values are never invented!): `battery_capacity_kwh` (`Float`), `usable_battery_kwh` (`Float`), `claimed_range_km` (`Float`), `range_test_cycle` (`String(32)`), `motor_power_kw` (`Float`), `curb_weight_kg` (`Float`), `drag_coefficient` (`Float`), `frontal_area_m2` (`Float`), `max_ac_kw` (`Float`), `max_dc_kw` (`Float`), `supported_connectors` (`JSON`, nullable=True).
         - 3D mapping: `model_3d_category` (`Enum("car", "two_wheeler", "three_wheeler", "bus", "truck", "van", "pickup", "commercial", name="model_3d_category", native_enum=False)`, not null), `model_3d_asset_url` (`String(512)`, nullable=True), `is_generic_3d_fallback` (`Boolean`, not null, `default=True`, `server_default=sa.true()`).
         - `created_at`: `DateTime(timezone=True)`, not null, `server_default=sa.func.now()`.
         - Relationship `provenance_records` -> `VehicleSpecProvenance` (`back_populates="vehicle"`, `cascade="all, delete-orphan"`, `passive_deletes=True`).
       - `VehicleSpecProvenance` (`__tablename__ = "vehicle_spec_provenance"`):
         - `id` (`Integer` PK), `vehicle_id` (`ForeignKey("vehicles.id", ondelete="CASCADE")`, indexed, not null), `field_name` (`String(100)`, not null), `provenance_status` (`Enum("verified", "estimated", "unknown", "unavailable", name="provenance_status", native_enum=False)`, not null), `source_url` (`String(1024)`, nullable=True), `source_type` (`Enum("oem_spec", "gov_homologation", "manufacturer_brochure", "open_dataset", "physics_derived", name="provenance_source_type", native_enum=False)`, nullable=True), `market_country` (`String(100)`, nullable=True), `model_year` (`Integer`, nullable=True), `last_verified_at` (`DateTime(timezone=True)`, nullable=True), `notes` (`Text`, nullable=True).
         - Relationship `vehicle` -> `Vehicle` (`back_populates="provenance_records"`).
    3. Create `backend/app/models/station.py` (`ChargingStation`, `__tablename__ = "charging_stations"`):
       - Static metadata: `id` (`Integer` PK), `name` (`String(255)`, not null), `operator` (`String(150)`, nullable=True), `city` (`String(120)`, indexed, nullable=True), `state` (`String(120)`, indexed, nullable=True), `country` (`String(100)`, not null, `default="India"`, `server_default="India"`), `latitude` (`Float`, not null), `longitude` (`Float`, not null), `address` (`Text`, nullable=True), `access_type` (`String(64)`, nullable=True).
       - Static provenance: `static_provenance_status` (`Enum("verified", "estimated", "unknown", "unavailable", name="station_provenance_status", native_enum=False)`, not null, `default="unknown"`, `server_default="unknown"`), `source_url` (`String(1024)`, nullable=True), `source_type` (`String(64)`, nullable=True), `last_verified_at` (`DateTime(timezone=True)`, nullable=True).
       - Live availability (strictly separated per REQ-14 / ADR-007): `availability_status` (`Enum("available", "occupied", "offline", "unknown", "unavailable", name="station_availability_status", native_enum=False)`, not null, `default="unknown"`, `server_default="unknown"`), `is_live_verified` (`Boolean`, not null, `default=False`, `server_default=sa.false()`), `last_live_check_at` (`DateTime(timezone=True)`, nullable=True).
       - `created_at`: `DateTime(timezone=True)`, not null, `server_default=sa.func.now()`.
    4. Create `backend/app/models/__init__.py` importing and exporting `User`, `Vehicle`, `VehicleSpecProvenance`, `ChargingStation`.

    AVOID: Using `sa.text("0")` / `sa.text("1")` for Boolean `server_default` or PostgreSQL `native_enum=True`, because integer boolean defaults fail on PostgreSQL and native `CREATE TYPE` enums complicate cross-database Alembic migrations.
    AVOID: Setting fake numeric defaults (like `0.0` or placeholder `drag_coefficient`) on nullable EV spec columns; missing values must stay `None`/`NULL`.
    USE: `sa.true()`, `sa.false()`, `sa.func.now()`, and `Enum(..., native_enum=False)`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "from app.db.base import Base; import app.models; tables = set(Base.metadata.tables.keys()); assert tables == {'users', 'vehicles', 'vehicle_spec_provenance', 'charging_stations'}, tables; print('MODELS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All 4 core ORM models register cleanly onto `Base.metadata` with expected tables, relationships, nullable spec columns, and cross-DB-portable defaults.
  </done>
</task>

<task type="auto">
  <name>Configure Alembic for SQLite + PostgreSQL and generate initial migration 0001</name>
  <files>
    backend/alembic.ini
    backend/alembic/env.py
    backend/alembic/script.py.mako
    backend/alembic/versions/0001_initial_core_schema.py
  </files>
  <action>
    Configure Alembic cleanly and generate the initial migration revision creating `users`, `vehicles`, `vehicle_spec_provenance`, and `charging_stations`.

    Steps:
    1. Initialize or author `backend/alembic.ini` (`script_location = %(here)s/alembic`) and `backend/alembic/script.py.mako` (standard Alembic template).
    2. Author `backend/alembic/env.py`:
       - Insert `backend/` (`Path(__file__).resolve().parents[1]`) into `sys.path` if missing.
       - Import `Settings` from `app.core.config`, `Base` from `app.db.base`, `create_engine_for_url` from `app.db.session`, and `import app.models` so all 4 tables are loaded into `target_metadata = Base.metadata`.
       - Read `db_url = Settings().normalized_database_url` (fresh `Settings()` instance, NOT cached `get_settings()`, so tests or scripts overriding `DATABASE_URL` dynamically hit the right DB!).
       - In `run_migrations_offline()`: pass `url=db_url` directly to `context.configure(url=db_url, target_metadata=target_metadata, literal_binds=True, dialect_opts={"paramstyle": "named"}, render_as_batch=db_url.startswith("sqlite"))` (NEVER pass `db_url` through `config.set_main_option` if URL contains `%` characters).
       - In `run_migrations_online()`: call `create_engine_for_url(db_url)` directly, connect, and pass `render_as_batch=db_url.startswith("sqlite")` to `context.configure(...)`.
    3. Ensure no stale `backend/voltpath.db` exists prior to revision generation, generate the initial migration deterministically using `.\.venv\Scripts\python.exe -m alembic revision --autogenerate --rev-id 0001 -m "initial_core_schema"` inside `backend/`, inspect `backend/alembic/versions/0001_initial_core_schema.py` to confirm both `upgrade()` and `downgrade()` cleanly create and drop all 4 tables with zero extra/missing columns, and run `alembic upgrade head` + `alembic check` on local SQLite.

    AVOID: Caching `DATABASE_URL` in `env.py` across environment overrides or leaving `sqlalchemy.url` hardcoded to a dev path in `alembic.ini`.
    USE: Fresh `Settings().normalized_database_url` inside `env.py` and `render_as_batch=True` when using SQLite.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m alembic upgrade head ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m alembic check ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output "ALEMBIC_HEAD_AND_CHECK_OK" } finally { Pop-Location }
  </verify>
  <done>
    `0001_initial_core_schema.py` exists, `alembic upgrade head` creates all 4 tables cleanly, and `alembic check` confirms zero schema drift.
  </done>
</task>

<task type="auto">
  <name>Write integration tests for Alembic lifecycle, PostgreSQL DDL, and ORM constraints</name>
  <files>
    backend/tests/test_migrations_and_models.py
  </files>
  <action>
    Write thorough integration tests verifying real Alembic migrations, SQLite + PostgreSQL compatibility, FK cascades, and strict provenance/station defaults.

    Steps:
    1. Create `backend/tests/test_migrations_and_models.py`:
       - **Test 1 (Alembic full cycle + drift check on isolated `tmp_path` SQLite DB)**:
         Set `DATABASE_URL=sqlite:///{tmp_path / 'test_mig.db'}`, run `alembic.command.upgrade(cfg, "head")`, inspect via `sqlalchemy.inspect(engine)` that all 4 tables (`users`, `vehicles`, `vehicle_spec_provenance`, `charging_stations`) and expected key columns exist, run `alembic.command.check(cfg)`, then run `alembic.command.downgrade(cfg, "base")` asserting 0 tables remain (except `alembic_version`), then `upgrade(cfg, "head")` again.
       - **Test 2 (PostgreSQL DDL offline compilation check)**:
         Verify every table in `Base.metadata` compiles cleanly with `sqlalchemy.dialects.postgresql.dialect()` (`CreateTable(table).compile(dialect=postgresql.dialect())`) and verify `alembic.command.upgrade(Config(alembic_ini_path, stdout=buf), "head", sql=True)` under `DATABASE_URL="postgresql+psycopg://postgres:postgres@localhost:5432/voltpath"` writes clean PostgreSQL `CREATE TABLE` DDL for all 4 tables using `BOOLEAN` defaults (`false`/`true`) rather than SQLite `0`/`1`.
       - **Test 3 (Vehicle nullability & Provenance cascade delete)**:
         Insert a `Vehicle` with `category="two_wheeler"`, `model_3d_category="two_wheeler"`, and `None` for unverified specs (`drag_coefficient=None`, `battery_capacity_kwh=None`), attach a `VehicleSpecProvenance` row (`provenance_status="verified"`, `source_type="oem_spec"`, `source_url="https://example.com"`), commit, verify `is_generic_3d_fallback is True` and unverified fields stay `None`. Then delete the `Vehicle` and assert the child `VehicleSpecProvenance` row is cascade-deleted.
       - **Test 4 (ChargingStation static vs live defaults & User unique email)**:
         Insert a `ChargingStation` without explicit live fields and assert `is_live_verified is False` and `availability_status == "unknown"`. Insert a `User` and assert inserting a second `User` with the same email raises `sqlalchemy.exc.IntegrityError`.

    AVOID: Testing against the shared dev `voltpath.db` file or mocking SQLAlchemy/Alembic commands.
    USE: Isolated `tmp_path` SQLite databases and real Alembic `command.upgrade` / `command.downgrade` / `command.check` APIs.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests\test_migrations_and_models.py -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All migration lifecycle, PostgreSQL DDL compilation, cascade delete, nullability, default, and uniqueness tests pass in `pytest`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] All 4 core tables (`users`, `vehicles`, `vehicle_spec_provenance`, `charging_stations`) exist in ORM and Alembic migration `0001`
- [ ] Alembic `upgrade head`, `downgrade base`, `upgrade head`, and `check` pass on clean SQLite and compile valid PostgreSQL DDL
- [ ] Unverified EV fields stay `None`/`NULL` (no invented defaults) and `charging_stations` defaults `is_live_verified=False` and `availability_status="unknown"`

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
