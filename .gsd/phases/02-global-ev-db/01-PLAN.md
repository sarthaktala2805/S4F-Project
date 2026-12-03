---
phase: 2
plan: 01
wave: 1
depends_on: []
files_modified:
  - backend/data/ev_seed.json
  - backend/app/seeds/__init__.py
  - backend/app/seeds/ev_seed_loader.py
  - backend/tests/test_ev_seed.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Curated Global EV seed dataset covers all 8 required categories (car, two_wheeler, three_wheeler, bus, truck, van, pickup, commercial) with at least 2 realistic EVs per category"
    - "Every specification field in TRACKED_SPEC_FIELDS carries explicit per-spec provenance (source_url, source_type, market_country, model_year, last_verified_at, provenance_status: verified | estimated | unknown | unavailable)"
    - "Unverified or unsupported technical specs remain strictly null in JSON and NULL in SQLite (never invented defaults) and carry provenance_status 'unknown' or 'unavailable'"
    - "Idempotent seed loader validates schema/provenance invariants, upserts vehicles and vehicle_spec_provenance cleanly across repeated runs without creating duplicates, and populates local voltpath.db"
  artifacts:
    - path: "backend/data/ev_seed.json"
      provides: "Curated global + India EV dataset across all 8 categories with strict per-spec provenance and honest nulls"
    - path: "backend/app/seeds/__init__.py"
      provides: "Seeds package export for seed_ev_catalog and validation models"
    - path: "backend/app/seeds/ev_seed_loader.py"
      provides: "Pydantic-validated idempotent seed loader + CLI entrypoint (python -m app.seeds.ev_seed_loader)"
    - path: "backend/tests/test_ev_seed.py"
      provides: "Real pytest validation, invariant rejection, nullability, and idempotency tests on Alembic-migrated SQLite DB"
  key_links:
    - from: "backend/app/seeds/ev_seed_loader.py"
      to: "backend/data/ev_seed.json"
      via: "DEFAULT_SEED_PATH loading and Pydantic SeedCatalog validation"
    - from: "backend/app/seeds/ev_seed_loader.py"
      to: "backend/app/models/vehicle.py"
      via: "Idempotent SQLAlchemy upserts into Vehicle and VehicleSpecProvenance"
---

# Plan 2.01: Curated Global EV Seed Dataset, Provenance Invariants & Idempotent Loader

## Objective
Create Milestone 2A's curated Global EV seed dataset across all 8 categories (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`), implement a strictly validated and idempotent SQLAlchemy seed loader with a runnable CLI, and verify schema compliance, zero invented values, and idempotent database persistence via real `pytest` integration tests.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/models/vehicle.py
- backend/app/db/session.py
- backend/alembic/versions/0001_initial_core_schema.py

## Tasks

<task type="auto">
  <name>Author curated Global EV seed JSON across all 8 categories with strict per-spec provenance and zero invented values</name>
  <files>
    backend/data/ev_seed.json
  </files>
  <action>
    Create `backend/data/ev_seed.json` containing a curated catalog of at least 16 well-known India and global EVs (>= 2 vehicles in each of the 8 `VEHICLE_CATEGORIES`: `car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`).

    Steps:
    1. Structure `backend/data/ev_seed.json` as a JSON object with `"version": "1.0"`, `"verified_at": "2026-12-03T00:00:00Z"`, and `"vehicles": [...]`.
    2. Include >= 2 representative models per category across India & global markets, for example:
       - `car`: Tata Nexon.ev Long Range (India), Tesla Model 3 RWD (United States), Hyundai IONIQ 5 Long Range (Global / South Korea)
       - `two_wheeler`: Ather 450X 3.7 kWh (India), TVS iQube ST 5.1 kWh (India)
       - `three_wheeler`: Mahindra Treo Plus (India), Piaggio Ape E-City FX Max (India)
       - `bus`: BYD K9 / B12 Electric Transit Bus (Global), Tata Ultra Electric 9m Bus (India)
       - `truck`: Volvo FH Electric (Sweden), Freightliner eCascadia (United States)
       - `van`: Ford E-Transit Cargo Van (United States), Renault Kangoo E-Tech Electric (France)
       - `pickup`: Ford F-150 Lightning (United States), Rivian R1T (United States)
       - `commercial`: Tata Ace EV (India), Mahindra Zor Grand (India)
    3. For every vehicle entry, populate `make`, `model`, `variant`, `model_year`, `market_country`, `category`, technical spec fields (`battery_capacity_kwh`, `usable_battery_kwh`, `claimed_range_km`, `range_test_cycle`, `motor_power_kw`, `curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`, `max_ac_kw`, `max_dc_kw`, `supported_connectors`), and 3D fallback fields (`model_3d_category` matching `category`, `model_3d_asset_url: null`, `is_generic_3d_fallback: true`).
    4. Enforce strict honesty on missing specifications:
       - Whenever an OEM does NOT publicly publish an attribute (e.g., `drag_coefficient` and `frontal_area_m2` on two-wheelers, three-wheelers, buses, trucks, vans, and commercial vehicles; or `usable_battery_kwh` when only gross kWh is published), set that JSON field explicitly to `null`.
       - Whenever a vehicle lacks a capability (e.g., `max_dc_kw` on AC-only three-wheelers/scooters without DC fast charging), set `max_dc_kw: null` and mark its provenance status `"unavailable"`.
    5. Include a `"provenance"` array (or map) covering all 11 tracked technical specification fields (`battery_capacity_kwh`, `usable_battery_kwh`, `claimed_range_km`, `range_test_cycle`, `motor_power_kw`, `curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`, `max_ac_kw`, `max_dc_kw`, `supported_connectors`) for EVERY vehicle, with:
       - `field_name`
       - `provenance_status`: `"verified"` | `"estimated"` | `"unknown"` | `"unavailable"`
       - `source_url`: official OEM / manufacturer brochure / gov homologation / EPA / ARAI URL (`https://...`) for every verified/estimated spec (and pointing to the inspected OEM spec page when confirming `"unavailable"`/`"unknown"` where applicable, or `null` if no source publishes it)
       - `source_type`: `"oem_spec"` | `"gov_homologation"` | `"manufacturer_brochure"` | `"open_dataset"` | `"physics_derived"` (using `app.models.vehicle.PROVENANCE_SOURCE_TYPES`)
       - `market_country`: string matching the vehicle market
       - `model_year`: integer matching the spec model year
       - `last_verified_at`: ISO-8601 UTC timestamp string (e.g., `"2026-12-03T00:00:00Z"`)
       - `notes`: concise provenance explanation (e.g., `"Manufacturer brochure specifies gross capacity; net usable capacity undisclosed"`).

    AVOID: Inventing `drag_coefficient`, `frontal_area_m2`, `usable_battery_kwh`, or `max_dc_kw` guesses for unverified vehicles; or marking any `null` field as `"verified"`; or using `"VoltPath AI"` anywhere in notes. If any specification cannot be verified from a real official OEM, brochure, or homologation source during authoring, leave it `null` with `"unknown"` or `"unavailable"`.
    USE: Real published OEM/homologation values where known and explicit `null` + `"unknown"`/`"unavailable"` provenance wherever unpublished or absent.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from pathlib import Path; data = json.loads(Path('data/ev_seed.json').read_text(encoding='utf-8')); vehs = data['vehicles']; cats = {v['category'] for v in vehs}; expected = {'car','two_wheeler','three_wheeler','bus','truck','van','pickup','commercial'}; assert cats == expected, cats; assert len(vehs) >= 16; assert any(v['drag_coefficient'] is None for v in vehs); print('SEED_JSON_OK', len(vehs))" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/data/ev_seed.json` is valid JSON containing >= 16 EVs covering all 8 categories, complete per-spec provenance entries, and explicit `null` values for unverified/unavailable specifications.
  </done>
</task>

<task type="auto">
  <name>Implement Pydantic-validated, idempotent EV seed loader and seed local voltpath.db</name>
  <files>
    backend/app/seeds/__init__.py
    backend/app/seeds/ev_seed_loader.py
  </files>
  <action>
    Implement the seed validation schema, idempotent upsert loader, and CLI entrypoint, then run it to populate `backend/voltpath.db`.

    Steps:
    1. Create `backend/app/seeds/__init__.py` exporting `SeedSummary`, `load_and_validate_seed`, and `seed_ev_catalog`.
    2. Create `backend/app/seeds/ev_seed_loader.py`:
       - Define `TRACKED_SPEC_FIELDS: tuple[str, ...]` covering all 11 technical spec fields: `battery_capacity_kwh`, `usable_battery_kwh`, `claimed_range_km`, `range_test_cycle`, `motor_power_kw`, `curb_weight_kg`, `drag_coefficient`, `frontal_area_m2`, `max_ac_kw`, `max_dc_kw`, `supported_connectors`.
       - Define Pydantic v2 models `SeedProvenanceEntry`, `SeedVehicleEntry`, and `SeedCatalog` validating:
         - `category` and `model_3d_category` belong to `VEHICLE_CATEGORIES` (`app.models.vehicle`).
         - `provenance_status` belongs to `PROVENANCE_STATUSES` and `source_type` (when non-null) belongs to `PROVENANCE_SOURCE_TYPES`.
         - `source_url` (when non-null) starts with `"http://"` or `"https://"`.
         - **Zero-invented-values invariant** (`@model_validator(mode="after")`):
           - Every vehicle MUST supply a provenance entry for every field in `TRACKED_SPEC_FIELDS` with no duplicate `field_name`.
           - If `getattr(vehicle, field) is None`: `provenance_status` MUST be `"unknown"` or `"unavailable"` (NEVER `"verified"` or `"estimated"`).
           - If `getattr(vehicle, field) is not None`: `provenance_status` MUST be `"verified"` or `"estimated"`, AND `source_url`, `source_type`, `market_country`, `model_year`, and `last_verified_at` MUST all be non-null!
         - Catalog-level validator ensuring all 8 categories in `VEHICLE_CATEGORIES` are represented at least once.
       - Implement `load_and_validate_seed(seed_path: Path | None = None) -> SeedCatalog` defaulting to `Path(__file__).resolve().parents[2] / "data" / "ev_seed.json"`.
       - Implement `seed_ev_catalog(db: Session, seed_path: Path | None = None) -> SeedSummary`:
         - Match existing `Vehicle` rows by natural key `(make, model, variant, model_year, market_country, category)` handling nullable `variant`/`model_year`/`market_country` with `col.is_(None) if val is None else col == val`.
         - Insert new `Vehicle` or update existing `Vehicle` scalar technical fields and 3D fallback fields without duplicating rows.
         - Upsert `VehicleSpecProvenance` rows keyed by `(vehicle_id, field_name)` (converting naive/aware timestamps cleanly to UTC `datetime`).
         - Commit and return `SeedSummary(created_vehicles=..., updated_vehicles=..., total_vehicles=..., provenance_records_upserted=...)`.
       - Implement `main()` CLI (`if __name__ == "__main__":`) accepting optional `--seed-file` path, running `seed_ev_catalog` against `SessionLocal()`, and printing the exact single-line summary `f"SEED_SUMMARY created={summary.created_vehicles} updated={summary.updated_vehicles} total={summary.total_vehicles} provenance={summary.provenance_records_upserted}"`.
    3. Run `.\.venv\Scripts\python.exe -m alembic upgrade head` and `.\.venv\Scripts\python.exe -m app.seeds.ev_seed_loader` inside `backend/` twice in a row to populate `backend/voltpath.db` and verify idempotency on the second run (`created_vehicles == 0`).

    AVOID: Calling `Base.metadata.create_all()` inside the seed loader (schema lifecycle belongs strictly to Alembic) or relying on SQL `UNIQUE(variant, ...)` with nullable columns that treat `NULL != NULL`.
    USE: Explicit SQLAlchemy `is_(None)` natural-key lookups and strict Pydantic `@model_validator` invariants.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m alembic upgrade head ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m app.seeds.ev_seed_loader ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $second = .\.venv\Scripts\python.exe -m app.seeds.ev_seed_loader ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Output $second; if ($second -notmatch "created=0") { throw "Expected idempotent second run with created=0" } } finally { Pop-Location }
  </verify>
  <done>
    `ev_seed_loader.py` validates `ev_seed.json`, populates `backend/voltpath.db` cleanly via Alembic-managed schema, and outputs `created=0` on the second idempotent run.
  </done>
</task>

<task type="auto">
  <name>Write and run pytest validation, nullability, and idempotency tests for the Global EV seed</name>
  <files>
    backend/tests/test_ev_seed.py
  </files>
  <action>
    Write comprehensive real-database `pytest` tests in `backend/tests/test_ev_seed.py` verifying the seed JSON, provenance invariants, negative validation rejections, and database idempotency on an isolated Alembic-migrated `tmp_path` SQLite DB.

    Steps:
    1. Create `backend/tests/test_ev_seed.py` with an Alembic-migrated `tmp_path` SQLite fixture (`command.upgrade(cfg, "head")`, `create_engine_for_url`).
    2. Write tests covering:
       - **All 8 categories & catalog richness**: `load_and_validate_seed()` succeeds on `backend/data/ev_seed.json`, covers every category in `VEHICLE_CATEGORIES`, and has >= 2 vehicles per category.
       - **Zero invented values & full provenance mapping**: Seed into fresh DB via `seed_ev_catalog(session)`. Verify every `Vehicle` row has `len(v.provenance_records) == len(TRACKED_SPEC_FIELDS)`, every `None` attribute has `provenance_status in {"unknown", "unavailable"}`, every non-`None` attribute has `provenance_status in {"verified", "estimated"}` + valid `http(s)://` `source_url` + non-null `source_type`, `market_country`, `model_year`, and `last_verified_at`. Also confirm at least one vehicle preserves `drag_coefficient is None` and `max_dc_kw is None` in SQLite.
       - **Idempotent repeated seeding**: Run `seed_ev_catalog(session)` a first time (`created_vehicles == N`, `updated_vehicles == 0`), run it a second time (`created_vehicles == 0`, `updated_vehicles == N`), and verify total `Vehicle` and `VehicleSpecProvenance` row counts remain identical!
       - **Negative invariant checks**: Write temporary invalid seed JSON files to `tmp_path` and assert `load_and_validate_seed(bad_path)` raises `ValidationError`/`ValueError` when:
         (a) a `null` field (`drag_coefficient: null`) falsely claims `provenance_status: "verified"`,
         (b) a populated field (`battery_capacity_kwh: 50.0`) omits `source_url` or sets `provenance_status: "unknown"`,
         (c) a category is missing from the catalog or uses an invalid enum value.
    3. Run the full `backend/tests` suite (`pytest tests -v`) to verify all Phase 1 + Milestone 2A tests pass with zero regressions.

    AVOID: Mocking `seed_ev_catalog`, `Session`, or `ev_seed.json` validation logic; run against real Alembic migrations and real SQLite queries.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All tests in `tests/test_ev_seed.py` and Phase 1 tests pass against real Alembic-migrated SQLite databases with zero regressions.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] All 8 EV categories (`car`, `two_wheeler`, `three_wheeler`, `bus`, `truck`, `van`, `pickup`, `commercial`) are represented in `backend/data/ev_seed.json` and `backend/voltpath.db`
- [ ] Every specification in `TRACKED_SPEC_FIELDS` has explicit provenance (`source_url`, `source_type`, `market_country`, `model_year`, `last_verified_at`, `provenance_status`), with `null` values strictly preserved and marked `unknown`/`unavailable`
- [ ] `seed_ev_catalog` runs idempotently and rejects invalid/fabricated provenance via Pydantic invariants
- [ ] Full backend `pytest tests -v` passes with zero regressions

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
