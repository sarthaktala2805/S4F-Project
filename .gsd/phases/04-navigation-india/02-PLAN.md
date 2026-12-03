---
phase: 4
plan: 02
wave: 2
depends_on: ["01"]
files_modified:
  - backend/app/models/station.py
  - backend/app/models/__init__.py
  - backend/alembic/versions/0003_add_charging_connectors_table.py
  - backend/data/india_stations_seed.json
  - backend/app/seeds/station_seed_loader.py
  - backend/app/seeds/ocm_sync.py
  - backend/app/seeds/__init__.py
  - backend/tests/test_migrations_and_models.py
  - backend/tests/test_station_seed.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "ChargingConnector ORM model (charging_connectors table) and ChargingStation.connectors cascade relationship are created cleanly via Alembic migration 0003 (revises 0002) with SQLite and PostgreSQL compatibility"
    - "backend/data/india_stations_seed.json provides curated India-wide static charging stations across major metros and national highway corridors with connectors (CCS2, Type 2, Bharat DC-001, Bharat AC-001, LECCS, 15A-AC-Socket) and strictly separates static metadata from live availability (is_live_verified=false, availability_status='unknown'/'unavailable', last_live_check_at=null)"
    - "Idempotent station_seed_loader.py validates static-vs-live separation invariants and upserts stations/connectors cleanly, and ocm_sync.py supports optional OpenChargeMap sync with X-API-Key, CC BY 4.0 attribution, and unverified live status"
    - "Alembic 0001 -> 0002 -> 0003 upgrade/check/downgrade tests, PostgreSQL DDL checks, seed tests, and mocked OCM sync tests pass in pytest, and backend/voltpath.db is upgraded to 0003 (head) and seeded"
  artifacts:
    - path: "backend/app/models/station.py"
      provides: "ChargingStation.connectors relationship and ChargingConnector ORM model"
    - path: "backend/app/models/__init__.py"
      provides: "Exports ChargingConnector onto Base.metadata"
    - path: "backend/alembic/versions/0003_add_charging_connectors_table.py"
      provides: "Portable Alembic migration 0003 (down_revision='0002') creating/dropping charging_connectors"
    - path: "backend/data/india_stations_seed.json"
      provides: "Curated India-wide static charging station catalog covering major metros and highway corridors"
    - path: "backend/app/seeds/station_seed_loader.py"
      provides: "Pydantic-validated idempotent India station & connector seed loader + CLI"
    - path: "backend/app/seeds/ocm_sync.py"
      provides: "Optional OpenChargeMap India sync helper with CC BY 4.0 attribution and strict is_live_verified=False"
    - path: "backend/tests/test_migrations_and_models.py"
      provides: "Extended Alembic 0003 lifecycle, PostgreSQL DDL, and cascade delete tests"
    - path: "backend/tests/test_station_seed.py"
      provides: "Seed validation, idempotency, static-vs-live invariant, and mocked OCM sync tests"
  key_links:
    - from: "backend/alembic/versions/0003_add_charging_connectors_table.py"
      to: "backend/app/models/station.py"
      via: "charging_connectors table schema with FK station_id -> charging_stations.id ON DELETE CASCADE"
    - from: "backend/app/seeds/station_seed_loader.py"
      to: "backend/data/india_stations_seed.json"
      via: "load_and_validate_station_seed & seed_india_stations"
    - from: "backend/app/seeds/ocm_sync.py"
      to: "backend/app/models/station.py"
      via: "sync_ocm_india_stations storing OCM static metadata with is_live_verified=False and CC BY 4.0 attribution"
---

# Plan 4.02: Milestone 4B (Part 1) — `ChargingConnector` ORM, Alembic `0003`, India Station Seed & OCM Sync

## Objective
Add the `ChargingConnector` ORM model and Alembic migration `0003` (`charging_connectors` table, revising `0002`), curate `backend/data/india_stations_seed.json` covering major Indian metros and national highway corridors, build an idempotent seed loader and optional OpenChargeMap (`CC BY 4.0`) sync helper enforcing strict separation of static station metadata from `is_live_verified=False` availability, and verify migrations, seed data, and mocked OCM sync with `pytest`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/models/station.py
- backend/app/models/__init__.py
- backend/alembic/versions/0002_add_ml_models_table.py
- backend/app/seeds/ev_seed_loader.py
- backend/data/ev_seed.json
- backend/tests/test_migrations_and_models.py

## Tasks

<task type="auto">
  <name>Add ChargingConnector ORM model, Alembic migration 0003 (revises 0002), and migration lifecycle tests</name>
  <files>
    backend/app/models/station.py
    backend/app/models/__init__.py
    backend/alembic/versions/0003_add_charging_connectors_table.py
    backend/tests/test_migrations_and_models.py
  </files>
  <action>
    Extend `station.py` with `ChargingConnector`, create portable Alembic migration `0003`, and expand `test_migrations_and_models.py` to cover `0002 <-> 0003`.

    Steps:
    1. Update `backend/app/models/station.py`:
       - Add `connectors: Mapped[list["ChargingConnector"]] = relationship("ChargingConnector", back_populates="station", cascade="all, delete-orphan", passive_deletes=True)` onto `ChargingStation`.
       - Define `ChargingConnector(Base)` (`__tablename__ = "charging_connectors"`):
         - `id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)`
         - `station_id: Mapped[int] = mapped_column(ForeignKey("charging_stations.id", ondelete="CASCADE"), index=True, nullable=False)`
         - `connector_type: Mapped[str] = mapped_column(String(64), index=True, nullable=False)`
         - `power_kw: Mapped[float | None] = mapped_column(Float, nullable=True)` (strictly nullable when undisclosed)
         - `count: Mapped[int | None] = mapped_column(Integer, nullable=True)`
         - `provenance_status: Mapped[str] = mapped_column(Enum(*STATION_PROVENANCE_STATUSES, name="connector_provenance_status", native_enum=False), nullable=False, default="unknown", server_default="unknown")`
         - `station: Mapped["ChargingStation"] = relationship("ChargingStation", back_populates="connectors")`
    2. Export `ChargingConnector` in `backend/app/models/__init__.py`.
    3. Create `backend/alembic/versions/0003_add_charging_connectors_table.py`:
       - `revision = '0003'`, `down_revision = '0002'`.
       - `upgrade()`: create `charging_connectors` with `op.f('fk_charging_connectors_station_id_charging_stations')` (`ondelete='CASCADE'`) and `op.f('pk_charging_connectors')`, plus indexes `op.f('ix_charging_connectors_station_id')` and `op.f('ix_charging_connectors_connector_type')` using `with op.batch_alter_table('charging_connectors', schema=None)`.
       - `downgrade()`: drop both indexes cleanly and `op.drop_table('charging_connectors')`.
    4. Update `backend/tests/test_migrations_and_models.py`:
       - Add `"charging_connectors"` to `EXPECTED_TABLES`.
       - Verify `0002 -> 0003` upgrade, `alembic check` (`No new upgrade operations detected.`), `0003 -> 0002` downgrade removing `charging_connectors` without breaking `ml_models`/`charging_stations`, PostgreSQL `CreateTable` DDL compilation (`DEFAULT 0`/`DEFAULT 1` absent), and cascade deletion of `ChargingConnector` rows when parent `ChargingStation` is deleted.

    AVOID: Modifying `0001` or `0002` migrations; AVOID hardcoding SQLite-only `0`/`1` boolean defaults or omitting `op.f(...)` constraint naming conventions.
    USE: `sa.false()`/`sa.true()` for portable SQLite + PostgreSQL migrations and `ondelete="CASCADE"` on `station_id`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests/test_migrations_and_models.py -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `ChargingConnector` and Alembic `0003` pass all upgrade, `alembic check`, downgrade, PostgreSQL DDL, and cascade-delete tests.
  </done>
</task>

<task type="auto">
  <name>Create curated India charging station seed JSON and Pydantic-validated idempotent seed loader</name>
  <files>
    backend/data/india_stations_seed.json
    backend/app/seeds/station_seed_loader.py
    backend/app/seeds/__init__.py
  </files>
  <action>
    Author India-wide curated static charging station data and an idempotent loader that strictly enforces static-vs-live availability separation.

    Steps:
    1. Create `backend/data/india_stations_seed.json`:
       - Include ~30 curated charging stations across:
         - **Major Indian Metros**: Delhi NCR (New Delhi, Gurugram, Noida), Mumbai & Navi Mumbai, Bengaluru (Indiranagar, Electronic City, Whitefield), Chennai (Guindy, OMR), Hyderabad (HITEC City, Banjara Hills), Pune (Hinjewadi), Kolkata (Salt Lake), Ahmedabad (SG Highway).
         - **Major Highway Corridors** (important for EV corridor stop tests):
           - Mumbai–Pune Expressway (Khalapur, Lonavala)
           - Bengaluru–Mysuru–Chennai (Ramanagara, Mysuru, Hosur, Krishnagiri, Vellore, Sriperumbudur)
           - Delhi–Jaipur–Udaipur NH-48 (Neemrana, Jaipur, Kishangarh, Udaipur)
           - Delhi–Agra–Lucknow (Jewar, Agra, Kanpur, Lucknow)
           - Bengaluru–Hyderabad NH-44 (Anantapur, Kurnool)
           - Ahmedabad–Surat–Mumbai NH-48 (Vadodara, Surat, Vapi)
       - Include connectors matching VoltPath's Indian EV catalog (`CCS2`, `Type 2`, `Bharat DC-001`, `Bharat AC-001`, `LECCS`, `15A-AC-Socket`, `CHAdeMO`) with realistic operator metadata (Tata Power EZ Charge, Statiq, Jio-bp pulse, Zeon Charging, ChargeZone, Ather Grid, BESCOM/EESL), valid `source_url` (`https://...`), `source_type` (`operator_directory` | `gov_portal` | `open_dataset`), `static_provenance_status` (`verified` | `estimated`), and `last_verified_at`.
       - **Strict Honesty Invariant**: EVERY entry MUST have `"is_live_verified": false`, `"availability_status": "unknown"` (or `"unavailable"` for unverified/offline entries), and `"last_live_check_at": null`. Use `null` for any unknown `power_kw` / `count` with `provenance_status: "unknown"`.
    2. Create `backend/app/seeds/station_seed_loader.py`:
       - Pydantic models `SeedConnectorEntry`, `SeedStationEntry`, `SeedStationCatalog` (`ConfigDict(extra="forbid")`).
       - `model_validator` rejecting `is_live_verified=True`, rejecting `availability_status not in {"unknown", "unavailable"}`, rejecting non-null `last_live_check_at` on static seed entries, and verifying valid Indian geographic bounds (`6.0 <= latitude <= 38.5`, `68.0 <= longitude <= 98.0`).
       - `seed_india_stations(db: Session, seed_path: Path | None = None) -> StationSeedSummary`: idempotently upserts stations keyed by `(name, city, state)` and synchronizes child `ChargingConnector` rows cleanly without duplicating connectors on re-runs.
       - CLI `main()` runnable via `python -m app.seeds.station_seed_loader`.
    3. Update `backend/app/seeds/__init__.py` lazily (PEP 562 `__getattr__`, matching `ev_seed_loader`) to export `DEFAULT_STATION_SEED_PATH`, `StationSeedSummary`, `load_and_validate_station_seed`, `seed_india_stations`.

    AVOID: Putting `"available"` or `"occupied"` or `is_live_verified: true` in static seed data; AVOID eager importing `station_seed_loader` in `seeds/__init__.py` (causes `runpy` warning on `python -m app.seeds.station_seed_loader`).
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m app.seeds.station_seed_loader --help ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `india_stations_seed.json` validates against `SeedStationCatalog`, covers Indian metros and highway corridors, and `python -m app.seeds.station_seed_loader --help` exits `0` without `runpy` warnings.
  </done>
</task>

<task type="auto">
  <name>Implement optional OpenChargeMap India sync helper, write station seed/OCM tests, and migrate/seed local voltpath.db</name>
  <files>
    backend/app/seeds/ocm_sync.py
    backend/app/seeds/__init__.py
    backend/tests/test_station_seed.py
  </files>
  <action>
    Implement the optional OpenChargeMap (CC BY 4.0) sync helper, write comprehensive offline tests for static seeding and OCM sync, and upgrade + seed `backend/voltpath.db`.

    Steps:
    1. Create `backend/app/seeds/ocm_sync.py`:
       - Constant `OCM_ATTRIBUTION = "Open Charge Map (CC BY 4.0)"`.
       - Class/exception `OCMConfigError` when `OCM_API_KEY` is missing.
       - `fetch_ocm_india_stations(api_key: str, *, max_results: int = 100, base_url: str | None = None, user_agent: str | None = None, transport: httpx.BaseTransport | None = None) -> list[dict[str, Any]]`:
         - Calls `GET {base_url}/poi/` with `params={"countrycode": "IN", "maxresults": min(max_results, 250), "compact": "false", "verbose": "false"}` and headers `{"X-API-Key": api_key, "User-Agent": user_agent}`.
       - `sync_ocm_india_stations(db: Session, *, api_key: str | None = None, max_results: int = 100, transport: httpx.BaseTransport | None = None, settings: Settings | None = None) -> OCMSyncSummary`:
         - Maps OCM `AddressInfo` (`Title`, `AddressLine1`, `Town`, `StateOrProvince`, `Latitude`, `Longitude`), `OperatorInfo.Title`, `UsageType.Title`, and `Connections` (`ConnectionType.Title`, `PowerKW`, `Quantity`) into `ChargingStation` + `ChargingConnector`.
         - Sets `source_type = "open_charge_map"`, `source_url = f"https://openchargemap.org/site/poi/details/{poi_id}"`, `static_provenance_status = "estimated"`, and **strictly enforces** `is_live_verified = False`, `availability_status = "unknown"`, `last_live_check_at = None` (never trusting unverified OCM status fields as live occupancy!).
         - Returns `OCMSyncSummary` including `attribution = OCM_ATTRIBUTION`.
       - Export `OCM_ATTRIBUTION`, `OCMConfigError`, `OCMSyncSummary`, `sync_ocm_india_stations` lazily in `backend/app/seeds/__init__.py`.
    2. Create `backend/tests/test_station_seed.py`:
       - Test `load_and_validate_station_seed()` covers multiple metros + corridors, `>= 25` stations, zero `"VoltPath AI"`, and all major Indian connectors (`CCS2`, `Type 2`, `LECCS`, `15A-AC-Socket`).
       - Test validator rejects any seed entry attempting `is_live_verified=True` or `availability_status="available"`.
       - Test `seed_india_stations` idempotency on isolated `tmp_path` SQLite DB (1st run creates stations & connectors, 2nd run reports `created_stations=0`, connector counts unchanged).
       - Test `sync_ocm_india_stations` with `httpx.MockTransport` verifying `X-API-Key` + `User-Agent` headers, CC BY 4.0 attribution, `is_live_verified is False`, `availability_status == "unknown"`, and missing-key `OCMConfigError`.
    3. Run `.\.venv\Scripts\python.exe -m alembic upgrade head`, `.\.venv\Scripts\python.exe -m alembic check`, `.\.venv\Scripts\python.exe -m app.seeds.station_seed_loader` against `backend/voltpath.db`, and run `.\.venv\Scripts\python.exe -m pytest tests -v`.

    AVOID: Calling live OpenChargeMap API during `pytest`; AVOID storing live occupancy flags (`available`/`occupied`, `is_live_verified=True`) from static seeds or unverified OCM records.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m alembic upgrade head ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m alembic check ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m app.seeds.station_seed_loader ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/voltpath.db` is at `0003 (head)` with clean `alembic check` and seeded India stations, and full `pytest tests -v` passes with mocked OCM sync.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `ChargingConnector` (`charging_connectors`) exists via Alembic `0003` (revises `0002`) cleanly on SQLite & PostgreSQL
- [ ] Curated `india_stations_seed.json` seeds idempotently across Indian metros and highway corridors
- [ ] Every seeded and OCM-synced station strictly preserves `is_live_verified=False` and `availability_status` in `{"unknown", "unavailable"}`
- [ ] `alembic check` reports zero drift and `pytest tests -v` passes completely

## Success Criteria
- [ ] `alembic current` shows `0003 (head)` and `alembic check` exits `0`
- [ ] `test_migrations_and_models.py` and `test_station_seed.py` pass without hitting live external APIs
- [ ] Re-running `python -m app.seeds.station_seed_loader` creates `0` duplicates
