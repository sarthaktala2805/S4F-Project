---
phase: 5
plan: 01
wave: 1
depends_on: []
files_modified:
  - backend/app/models/dashboard.py
  - backend/app/models/sdg.py
  - backend/app/models/report.py
  - backend/app/models/__init__.py
  - backend/alembic/versions/0004_add_phase5_ecosystem_tables.py
  - backend/tests/test_migrations_and_models.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "SQLAlchemy ORM models exist for user_vehicles, saved_routes, journeys, sdg_partners, sdg_collaborations, and reports using SQLite + PostgreSQL compatible types (sa.true()/sa.false(), Enum(..., native_enum=False), explicit ondelete FK behaviors)"
    - "Alembic migration 0004 (down_revision='0003') creates all 6 Phase 5 tables and indexes cleanly, passes alembic check with zero schema drift, and downgrades cleanly back to 0003 -> 0002 -> 0001 -> base"
    - "PostgreSQL DDL compilation via CreateTable emits valid BOOLEAN DEFAULT false/true (zero DEFAULT 0 or DEFAULT 1) and ON DELETE CASCADE constraints across all 12 ORM tables"
    - "backend/voltpath.db is upgraded to 0004 (head) and backend/tests/test_migrations_and_models.py passes inside backend/.venv"
  artifacts:
    - path: "backend/app/models/dashboard.py"
      provides: "UserVehicle, SavedRoute, and Journey ORM models with user/vehicle/saved_route foreign keys"
    - path: "backend/app/models/sdg.py"
      provides: "SDGPartner and SDGCollaboration ORM models with sector, focus area, verification status, and seed flag"
    - path: "backend/app/models/report.py"
      provides: "Report ORM model for community data corrections on vehicle, station, and route entities"
    - path: "backend/app/models/__init__.py"
      provides: "Package export registering all 12 ORM models on Base.metadata"
    - path: "backend/alembic/versions/0004_add_phase5_ecosystem_tables.py"
      provides: "Portable Alembic revision 0004 revising 0003"
    - path: "backend/tests/test_migrations_and_models.py"
      provides: "Automated tests for Alembic 0001..0004 lifecycle, PostgreSQL DDL, and cascade deletes"
  key_links:
    - from: "backend/app/models/__init__.py"
      to: "backend/alembic/env.py"
      via: "import app.models populating Base.metadata for Alembic autogenerate and alembic check"
    - from: "backend/alembic/versions/0004_add_phase5_ecosystem_tables.py"
      to: "backend/alembic/versions/0003_add_charging_connectors_table.py"
      via: "down_revision = '0003' extending the migration chain without branching"
---

# Plan 5.01: Phase 5 Database Schema (`user_vehicles`, `saved_routes`, `journeys`, `sdg_partners`, `sdg_collaborations`, `reports`) & Migration `0004`

## Objective
Create the SQLAlchemy 2.0 ORM models and portable Alembic migration `0004` (`down_revision='0003'`) for Phase 5's User Dashboard, SDG 17 Collaboration Hub, and Admin/Reports tables, ensuring complete SQLite and PostgreSQL compatibility, cascade delete behavior, and zero schema drift.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/db/base.py
- backend/app/models/__init__.py
- backend/app/models/user.py
- backend/app/models/vehicle.py
- backend/app/models/station.py
- backend/alembic/versions/0003_add_charging_connectors_table.py
- backend/tests/test_migrations_and_models.py

## Tasks

<task type="auto">
  <name>Create Phase 5 SQLAlchemy ORM models and export all 12 tables in models/__init__.py</name>
  <files>
    backend/app/models/dashboard.py
    backend/app/models/sdg.py
    backend/app/models/report.py
    backend/app/models/__init__.py
  </files>
  <action>
    Create the 6 Phase 5 ORM models following VoltPath's existing SQLAlchemy 2.0 `Mapped` + `mapped_column` conventions so every column compiles cleanly on both SQLite and PostgreSQL.

    Steps:
    1. Create `backend/app/models/dashboard.py`:
       - Define `ROUTE_STRATEGIES: tuple[str, ...] = ("shortest", "fastest", "energy_efficient", "balanced")` and `CALCULATION_METHODS: tuple[str, ...] = ("physics", "ml_empirical")`.
       - `UserVehicle(Base)` (`__tablename__ = "user_vehicles"`):
         - `id: Mapped[int]` PK autoincrement
         - `user_id: Mapped[int]` (`ForeignKey("users.id", ondelete="CASCADE")`, `index=True`, `nullable=False`)
         - `vehicle_id: Mapped[int]` (`ForeignKey("vehicles.id", ondelete="CASCADE")`, `index=True`, `nullable=False`)
         - `nickname: Mapped[str | None]` (`String(120)`, `nullable=True`)
         - `current_soc_percent: Mapped[float | None]` (`Float`, `nullable=True`)
         - `is_primary: Mapped[bool]` (`Boolean`, `nullable=False`, `default=False`, `server_default=sa.false()`)
         - `created_at: Mapped[datetime]` (`DateTime(timezone=True)`, `nullable=False`, `server_default=sa.func.now()`)
         - Relationships to `User` (`passive_deletes=True`) and `Vehicle` (`passive_deletes=True`).
       - `SavedRoute(Base)` (`__tablename__ = "saved_routes"`):
         - `id`, `user_id` (`ForeignKey("users.id", ondelete="CASCADE")`, `index=True`, `nullable=False`), `vehicle_id` (`ForeignKey("vehicles.id", ondelete="SET NULL")`, `index=True`, `nullable=True`)
         - `name: Mapped[str]` (`String(160)`, `nullable=False`), `origin_label: Mapped[str]` (`String(255)`, `nullable=False`), `destination_label: Mapped[str]` (`String(255)`, `nullable=False`)
         - `origin_lat`, `origin_lon`, `destination_lat`, `destination_lon` (`Float`, `nullable=False`)
         - `route_geojson: Mapped[dict[str, Any]]` (`JSON`, `nullable=False`)
         - `strategy: Mapped[str]` (`Enum(*ROUTE_STRATEGIES, name="saved_route_strategy", native_enum=False)`, `nullable=False`, `default="energy_efficient"`, `server_default="energy_efficient"`)
         - `provider: Mapped[str]` (`String(64)`, `nullable=False`, `default="osrm"`, `server_default="osrm"`)
         - `distance_km: Mapped[float]`, `duration_min: Mapped[float]`, `predicted_kwh: Mapped[float]` (`Float`, `nullable=False`)
         - `calculation_method: Mapped[str]` (`Enum(*CALCULATION_METHODS, name="saved_route_calc_method", native_enum=False)`, `nullable=False`, `default="physics"`, `server_default="physics"`)
         - `starting_soc_percent: Mapped[float | None]` (`Float`, `nullable=True`), `estimated_end_soc_percent: Mapped[float | None]` (`Float`, `nullable=True`), `notes: Mapped[str | None]` (`Text`, `nullable=True`)
         - `created_at: Mapped[datetime]` (`DateTime(timezone=True)`, `nullable=False`, `server_default=sa.func.now()`)
       - `Journey(Base)` (`__tablename__ = "journeys"`):
         - `id`, `user_id` (`ForeignKey("users.id", ondelete="CASCADE")`, `index=True`, `nullable=False`), `vehicle_id` (`ForeignKey("vehicles.id", ondelete="SET NULL")`, `index=True`, `nullable=True`), `saved_route_id` (`ForeignKey("saved_routes.id", ondelete="SET NULL")`, `index=True`, `nullable=True`)
         - `title: Mapped[str]` (`String(160)`, `nullable=False`), `origin_label: Mapped[str]` (`String(255)`, `nullable=False`), `destination_label: Mapped[str]` (`String(255)`, `nullable=False`)
         - `route_geojson: Mapped[dict[str, Any] | None]` (`JSON`, `nullable=True`)
         - `strategy: Mapped[str | None]` (`Enum(*ROUTE_STRATEGIES, name="journey_strategy", native_enum=False)`, `nullable=True`)
         - `distance_km: Mapped[float]` (`Float`, `nullable=False`), `duration_min: Mapped[float | None]` (`Float`, `nullable=True`), `predicted_kwh: Mapped[float]` (`Float`, `nullable=False`), `actual_kwh: Mapped[float | None]` (`Float`, `nullable=True`)
         - `calculation_method: Mapped[str]` (`Enum(*CALCULATION_METHODS, name="journey_calc_method", native_enum=False)`, `nullable=False`, `default="physics"`, `server_default="physics"`)
         - `start_soc_percent: Mapped[float | None]`, `end_soc_percent: Mapped[float | None]`, `ambient_temp_c: Mapped[float | None]` (`Float`, `nullable=True`)
         - `road_condition: Mapped[str | None]` (`String(64)`, `nullable=True`), `notes: Mapped[str | None]` (`Text`, `nullable=True`)
         - `traveled_at: Mapped[datetime]`, `created_at: Mapped[datetime]` (`DateTime(timezone=True)`, `nullable=False`, `server_default=sa.func.now()`)
    2. Create `backend/app/models/sdg.py`:
       - Define `SDG_SECTORS: tuple[str, ...] = ("ev_manufacturer", "charging_provider", "university", "research_institute", "renewable_energy", "policy_ngo", "fleet_operator")`, `SDG_FOCUS_AREAS: tuple[str, ...] = ("clean_energy_grid", "charging_infrastructure", "open_telemetry_research", "battery_lifecycle", "fleet_electrification", "policy_standards")`, `SDG_VERIFICATION_STATUSES: tuple[str, ...] = ("pending", "verified", "rejected")`, `SDG_COLLAB_TYPES: tuple[str, ...] = ("research_data", "pilot_deployment", "charging_corridor", "curriculum_training", "renewable_integration", "policy_working_group")`, `SDG_COLLAB_STATUSES: tuple[str, ...] = ("open", "in_progress", "closed")`.
       - `SDGPartner(Base)` (`__tablename__ = "sdg_partners"`): `id`, `owner_user_id` (`ForeignKey("users.id", ondelete="SET NULL")`, `index=True`, `nullable=True`), `organization_name` (`String(200)`, `index=True`, `nullable=False`), `sector` (`Enum(..., native_enum=False)`, `index=True`), `sdg_focus_area` (`Enum(..., native_enum=False)`, `index=True`), `country` (`String(100)`, `index=True`, `nullable=False`, `default="India"`, `server_default="India"`), `city` (`String(120)`, `nullable=True`), `website_url` (`String(512)`, `nullable=True`), `contact_email` (`String(255)`, `nullable=True`), `description` (`Text`, `nullable=False`), `verification_status` (`Enum(*SDG_VERIFICATION_STATUSES, name="sdg_verification_status", native_enum=False)`, `index=True`, `nullable=False`, `default="pending"`, `server_default="pending"`), `is_seed_sample` (`Boolean`, `nullable=False`, `default=False`, `server_default=sa.false()`), `created_at` (`DateTime(timezone=True)`, `nullable=False`, `server_default=sa.func.now()`), plus `collaborations` relationship (`cascade="all, delete-orphan"`, `passive_deletes=True`).
       - `SDGCollaboration(Base)` (`__tablename__ = "sdg_collaborations"`): `id`, `partner_id` (`ForeignKey("sdg_partners.id", ondelete="CASCADE")`, `index=True`, `nullable=True`), `created_by_user_id` (`ForeignKey("users.id", ondelete="SET NULL")`, `index=True`, `nullable=True`), `title` (`String(200)`, `nullable=False`), `summary` (`Text`, `nullable=False`), `sector` (`Enum(..., native_enum=False)`, `index=True`), `sdg_focus_area` (`Enum(..., native_enum=False)`, `index=True`), `collaboration_type` (`Enum(..., native_enum=False)`), `region_focus` (`String(160)`, `nullable=False`, `default="India"`, `server_default="India"`), `status` (`Enum(*SDG_COLLAB_STATUSES, name="sdg_collab_status", native_enum=False)`, `index=True`, `nullable=False`, `default="open"`, `server_default="open"`), `contact_email` (`String(255)`, `nullable=True`), `external_url` (`String(512)`, `nullable=True`), `is_seed_sample` (`Boolean`, `nullable=False`, `default=False`, `server_default=sa.false()`), `created_at` (`DateTime(timezone=True)`, `nullable=False`, `server_default=sa.func.now()`).
    3. Create `backend/app/models/report.py`:
       - Define `REPORT_TARGET_TYPES: tuple[str, ...] = ("vehicle", "station", "route")` and `REPORT_STATUSES: tuple[str, ...] = ("open", "under_review", "resolved", "rejected")`.
       - `Report(Base)` (`__tablename__ = "reports"`): `id`, `reporter_user_id` (`ForeignKey("users.id", ondelete="SET NULL")`, `index=True`, `nullable=True`), `target_type` (`Enum(..., native_enum=False)`, `index=True`, `nullable=False`), `target_id` (`Integer`, `index=True`, `nullable=True`), `field_name` (`String(100)`, `nullable=True`), `suggested_value` (`String(512)`, `nullable=True`), `description` (`Text`, `nullable=False`), `source_url` (`String(1024)`, `nullable=True`), `status` (`Enum(*REPORT_STATUSES, name="report_status", native_enum=False)`, `index=True`, `nullable=False`, `default="open"`, `server_default="open"`), `admin_notes` (`Text`, `nullable=True`), `reviewed_by_user_id` (`ForeignKey("users.id", ondelete="SET NULL")`, `nullable=True`), `reviewed_at` (`DateTime(timezone=True)`, `nullable=True`), `created_at` (`DateTime(timezone=True)`, `nullable=False`, `server_default=sa.func.now()`).
    4. Export `UserVehicle`, `SavedRoute`, `Journey`, `SDGPartner`, `SDGCollaboration`, and `Report` alongside existing models in `backend/app/models/__init__.py`.

    AVOID: Using Python `False`/`True` or `"0"`/`"1"` as `server_default` on `Boolean` columns (use `sa.false()` / `sa.true()` so PostgreSQL DDL emits `DEFAULT false`/`DEFAULT true`); AVOID `native_enum=True` (use `native_enum=False` for SQLite/PostgreSQL portability).
    USE: Existing `Base` from `app.db.base` so deterministic `pk_`/`fk_`/`ix_` naming conventions match Alembic.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import app.models; from app.db.base import Base; from sqlalchemy.dialects import postgresql; from sqlalchemy.schema import CreateTable; expected = {'user_vehicles', 'saved_routes', 'journeys', 'sdg_partners', 'sdg_collaborations', 'reports'}; assert expected.issubset(Base.metadata.tables.keys()), Base.metadata.tables.keys(); pg = postgresql.dialect(); ddls = [str(CreateTable(Base.metadata.tables[t]).compile(dialect=pg)) for t in expected]; assert all('DEFAULT 0' not in d and 'DEFAULT 1' not in d for d in ddls), ddls; print('PHASE5_MODELS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All 6 Phase 5 ORM models are exported in `app.models`, registered in `Base.metadata`, and compile to valid PostgreSQL DDL without `DEFAULT 0`/`DEFAULT 1`.
  </done>
</task>

<task type="auto">
  <name>Create Alembic migration 0004, upgrade local voltpath.db, and expand migration tests</name>
  <files>
    backend/alembic/versions/0004_add_phase5_ecosystem_tables.py
    backend/tests/test_migrations_and_models.py
  </files>
  <action>
    Write Alembic migration `0004` (`down_revision='0003'`), apply it to `backend/voltpath.db`, verify `alembic check` reports zero drift, and expand `test_migrations_and_models.py` to test `0001..0004` upgrade/downgrade, PostgreSQL DDL, and cascade deletes.

    Steps:
    1. Create `backend/alembic/versions/0004_add_phase5_ecosystem_tables.py`:
       - `revision: str = '0004'`
       - `down_revision: Union[str, Sequence[str], None] = '0003'`
       - `upgrade()`: create `user_vehicles`, `saved_routes`, `journeys`, `sdg_partners`, `sdg_collaborations`, `reports` in dependency order with exact `op.f(...)` constraint/index names (`pk_...`, `fk_...`, `ix_...`), `sa.false()`/`sa.true()` boolean defaults, `sa.Enum(..., native_enum=False)`, `sa.func.now()`, and `with op.batch_alter_table(..., schema=None) as batch_op:` index creation matching `0003_add_charging_connectors_table.py`.
       - `downgrade()`: drop indexes via `batch_alter_table` and drop tables in reverse dependency order (`reports`, `sdg_collaborations`, `sdg_partners`, `journeys`, `saved_routes`, `user_vehicles`).
    2. Update `backend/tests/test_migrations_and_models.py`:
       - Add the 6 new table names to `EXPECTED_TABLES`.
       - Update `test_alembic_upgrade_check_downgrade_and_reupgrade` to verify `0003` does not have the Phase 5 tables yet, `head` (`0004`) creates all 12 tables and expected columns, `command.check(cfg)` passes, and downgrading `0004 -> 0003 -> 0002 -> 0001 -> base` then re-upgrading to `head` works cleanly.
       - Update `test_postgresql_ddl_compilation_and_offline_alembic_sql` to check PostgreSQL DDL (`DEFAULT false`, `ON DELETE CASCADE`, zero `DEFAULT 0`/`DEFAULT 1`) for all 12 tables.
       - Add cascade-delete tests confirming: deleting a `User` cascades to `user_vehicles`, `saved_routes`, and `journeys`; deleting an `SDGPartner` cascades to `sdg_collaborations`; and `Report` allows `target_type in ('vehicle', 'station', 'route')`.
    3. Inside `backend/`, run `.\.venv\Scripts\python.exe -m alembic upgrade head`, `.\.venv\Scripts\python.exe -m alembic current` (expect `0004 (head)`), `.\.venv\Scripts\python.exe -m alembic check` (expect zero drift), and `.\.venv\Scripts\python.exe -m pytest tests/test_migrations_and_models.py -v`.

    AVOID: Leaving any column/index mismatch between ORM models and `0004` migration (`alembic check` will immediately catch drift); AVOID dropping parent tables before child tables in `downgrade()`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m alembic upgrade head ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m alembic check ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m pytest tests/test_migrations_and_models.py -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `alembic current` reports `0004 (head)`, `alembic check` reports zero drift on `voltpath.db`, and all tests in `tests/test_migrations_and_models.py` pass inside `backend/.venv`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] All 6 Phase 5 ORM tables (`user_vehicles`, `saved_routes`, `journeys`, `sdg_partners`, `sdg_collaborations`, `reports`) are exported in `backend/app/models/__init__.py`
- [ ] Alembic `0004` upgrades cleanly from `0003`, passes `alembic check`, and downgrades cleanly to `0003` and `base`
- [ ] All models compile cleanly to PostgreSQL DDL without `DEFAULT 0` / `DEFAULT 1`

## Success Criteria
- [ ] `alembic upgrade head` and `alembic check` exit `0`
- [ ] `pytest tests/test_migrations_and_models.py -v` passes with zero regressions
