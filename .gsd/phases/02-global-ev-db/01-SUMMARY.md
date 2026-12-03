---
phase: 2
plan: 01
completed_at: 2026-12-03T17:04:00+05:30
duration_minutes: 7
---

# Summary: Plan 2.01 — Curated Global EV Seed Dataset, Provenance Invariants & Idempotent Loader

## Results
- 3 tasks completed
- All verifications passed (17 curated EVs across all 8 categories, 187 provenance rows in `backend/voltpath.db`, 30/30 backend `pytest` tests passing)

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Author curated Global EV seed JSON across all 8 categories with strict per-spec provenance and zero invented values | pending single plan commit | ✅ |
| 2 | Implement Pydantic-validated, idempotent EV seed loader and seed local `voltpath.db` | pending single plan commit | ✅ |
| 3 | Write and run pytest validation, nullability, and idempotency tests for the Global EV seed | pending single plan commit | ✅ |

*(Per parent execution directive, all 3 verified tasks are committed together in a single plan commit at the end of Plan 2.01.)*

## Deviations Applied
None — executed as planned.

## Files Changed
- `backend/data/ev_seed.json` — Created curated Global & India EV dataset (17 vehicles covering all 8 `VEHICLE_CATEGORIES`: 3 `car`, 2 `two_wheeler`, 2 `three_wheeler`, 2 `bus`, 2 `truck`, 2 `van`, 2 `pickup`, 2 `commercial`) with explicit `null` values for unpublished/unavailable specs and complete 11-field per-spec provenance arrays.
- `backend/app/seeds/__init__.py` — Exported `SeedSummary`, `load_and_validate_seed`, `seed_ev_catalog`, and helper constants via lazy module attribute access so `python -m app.seeds.ev_seed_loader` executes with zero `runpy` `RuntimeWarning`.
- `backend/app/seeds/ev_seed_loader.py` — Implemented `TRACKED_SPEC_FIELDS`, Pydantic v2 models (`SeedProvenanceEntry`, `SeedVehicleEntry`, `SeedCatalog`) enforcing the zero-invented-values invariant, nullable-aware natural-key upserts (`seed_ev_catalog`), `SeedSummary`, and CLI entrypoint `main()`.
- `backend/tests/test_ev_seed.py` — Added real Alembic-migrated `tmp_path` SQLite integration tests covering 8-category coverage, nullability/provenance invariants, repeated idempotent seeding (including nullable natural keys), and 10 negative schema/provenance rejection cases.
- `.gsd/phases/02-global-ev-db/01-SUMMARY.md` — Recorded execution results and verification evidence for Plan 2.01.

## Verification
- Task 1 JSON check (`backend/.venv/Scripts/python.exe -c ...`): ✅ Passed (`SEED_JSON_OK 17`).
- Task 2 Alembic + idempotent CLI run (`alembic upgrade head`, `python -m app.seeds.ev_seed_loader` twice): ✅ Passed (`SEED_SUMMARY created=17 updated=0 total=17 provenance=187` on initial load; `SEED_SUMMARY created=0 updated=17 total=17 provenance=187` on repeated runs).
- Local `backend/voltpath.db` query verification: ✅ Passed (`DB_CATS {'bus': 2, 'car': 3, 'commercial': 2, 'pickup': 2, 'three_wheeler': 2, 'truck': 2, 'two_wheeler': 2, 'van': 2} PROV 187 NULL_CD 14`).
- Task 3 full backend test suite (`.\.venv\Scripts\python.exe -m pytest tests -v`): ✅ Passed (`30 passed, 2 warnings in 4.98s`).
