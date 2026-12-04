---
phase: 5
plan: 04
wave: 3
depends_on: ["01", "03"]
files_modified:
  - backend/data/sdg_partners_seed.json
  - backend/app/seeds/sdg_seed_loader.py
  - backend/app/seeds/__init__.py
  - backend/tests/test_sdg_seed.py
  - backend/app/schemas/sdg.py
  - backend/app/services/sdg_service.py
  - backend/app/api/v1/sdg.py
  - backend/app/main.py
  - backend/tests/test_sdg_api.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Curated SDG 17 sample seed (backend/data/sdg_partners_seed.json) covers EV manufacturers, charging providers, universities, research institutes, renewable energy orgs, policy NGOs, and fleet operators with is_seed_sample=true and loads idempotently via python -m app.seeds.sdg_seed_loader"
    - "GET /api/v1/sdg/partners and GET /api/v1/sdg/collaborations support public filtering by q, sector, sdg_focus_area, country, verification_status, collaboration_type, and status"
    - "POST /api/v1/sdg/partners requires partner or admin role (401 unauthenticated, 403 user) and forces verification_status='pending' for non-admins; POST /api/v1/sdg/collaborations allows authenticated users/partners/admins while enforcing partner ownership; PATCH/DELETE enforce owner-or-admin checks (403 otherwise)"
    - "app.openapi()['paths'] includes /api/v1/sdg/* routes and pytest tests -v passes inside backend/.venv"
  artifacts:
    - path: "backend/data/sdg_partners_seed.json"
      provides: "Curated sample SDG 17 partner profiles and collaboration initiatives clearly marked is_seed_sample=true"
    - path: "backend/app/seeds/sdg_seed_loader.py"
      provides: "Pydantic-validated idempotent SDG 17 seed loader and CLI"
    - path: "backend/app/schemas/sdg.py"
      provides: "Pydantic v2 contracts for SDGPartner, SDGCollaboration, facets, and list responses"
    - path: "backend/app/services/sdg_service.py"
      provides: "Public search/filter queries and role/ownership-enforced mutations"
    - path: "backend/app/api/v1/sdg.py"
      provides: "FastAPI router for /api/v1/sdg/*"
    - path: "backend/tests/test_sdg_seed.py"
      provides: "Seed validation and idempotency tests"
    - path: "backend/tests/test_sdg_api.py"
      provides: "Integration tests for public reads, filters, role restrictions, and ownership boundaries"
  key_links:
    - from: "backend/app/seeds/sdg_seed_loader.py"
      to: "backend/data/sdg_partners_seed.json"
      via: "load_and_validate_sdg_seed and seed_sdg_hub upserting sample SDG 17 records"
    - from: "backend/app/api/v1/sdg.py"
      to: "backend/app/services/sdg_service.py"
      via: "Public read endpoints and role/ownership-checked write endpoints"
    - from: "backend/app/main.py"
      to: "backend/app/api/v1/sdg.py"
      via: "application.include_router(sdg_router, prefix='/api/v1/sdg', tags=['sdg'])"
---

# Plan 5.04: Milestone 5B (Part 1) — Curated SDG 17 Seed Loader & `/api/v1/sdg/*` Backend API

## Objective
Deliver the Milestone 5B backend for the independent SDG 17 Collaboration Hub: a curated, honestly labeled SDG 17 sample seed catalog (`sdg_partners_seed.json` + idempotent `sdg_seed_loader.py`), public searchable/filterable partner and initiative endpoints, and role/ownership-enforced submission/editing APIs at `/api/v1/sdg/*`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/app/api/deps.py
- backend/app/models/sdg.py
- backend/app/seeds/__init__.py
- backend/app/seeds/station_seed_loader.py
- backend/app/main.py

## Tasks

<task type="auto">
  <name>Create curated sample SDG 17 seed JSON, Pydantic-validated idempotent loader, and seed tests</name>
  <files>
    backend/data/sdg_partners_seed.json
    backend/app/seeds/sdg_seed_loader.py
    backend/app/seeds/__init__.py
    backend/tests/test_sdg_seed.py
  </files>
  <action>
    Build and seed curated sample SDG 17 partnership profiles and collaboration initiatives that demonstrate all sectors and focus areas without misrepresenting fictional samples as verified third-party partnerships.

    Steps:
    1. Create `backend/data/sdg_partners_seed.json`:
       - Include 8–10 curated sample partner organizations spanning `ev_manufacturer`, `charging_provider`, `university`, `research_institute`, `renewable_energy`, `policy_ngo`, and `fleet_operator` (with India & global focus, e.g., solar-assisted highway charging consortium, university EV telemetry lab, 2W/3W fleet electrification working group, battery second-life research network), and 6–8 sample collaboration initiatives/requests across `research_data`, `pilot_deployment`, `charging_corridor`, `curriculum_training`, `renewable_integration`, and `policy_working_group`.
       - Mark every seed record `"is_seed_sample": true` and clearly indicate in descriptions that it is a curated VoltPath reference/sample SDG 17 collaboration template so users never mistake sample profiles for live signed partner contracts.
    2. Create `backend/app/seeds/sdg_seed_loader.py`:
       - Pydantic models `SeedSDGPartnerEntry`, `SeedSDGCollaborationEntry`, `SeedSDGCatalog` (`ConfigDict(extra="forbid")`), validating `sector in SDG_SECTORS`, `sdg_focus_area in SDG_FOCUS_AREAS`, `collaboration_type in SDG_COLLAB_TYPES`, valid `http://`/`https://` URLs when present, and enforcing `is_seed_sample=True`.
       - Implement `seed_sdg_hub(db: Session, seed_path: Path | None = None) -> SDGSeedSummary` upserting partners idempotently by `(organization_name, country)` and collaborations idempotently by `(title, sector)` (linking `partner_id` when `partner_organization_name` is specified).
       - Add `main(argv=None)` CLI entrypoint (`python -m app.seeds.sdg_seed_loader`) supporting `--seed-file` and `--help`.
    3. Register `DEFAULT_SDG_SEED_PATH`, `SDGSeedSummary`, `load_and_validate_sdg_seed`, and `seed_sdg_hub` lazily in `backend/app/seeds/__init__.py` (matching `station_seed_loader` pattern so `python -m app.seeds.sdg_seed_loader` emits zero `runpy` warnings).
    4. Write `backend/tests/test_sdg_seed.py` verifying schema validation, idempotency across two runs, `is_seed_sample=True`, invalid sector rejection, and `--help` CLI exit `0`; run `python -m app.seeds.sdg_seed_loader` against `backend/voltpath.db`.

    AVOID: Importing `sdg_seed_loader` eagerly at top-level in `app/seeds/__init__.py` (causes `runpy` RuntimeWarning on `python -m app.seeds.sdg_seed_loader`).
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m app.seeds.sdg_seed_loader ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m pytest tests/test_sdg_seed.py -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/voltpath.db` is seeded idempotently with curated sample SDG 17 partners/collaborations and `test_sdg_seed.py` passes inside `backend/.venv`.
  </done>
</task>

<task type="auto">
  <name>Implement SDG 17 Pydantic schemas, sdg_service.py, and mount /api/v1/sdg in main.py</name>
  <files>
    backend/app/schemas/sdg.py
    backend/app/services/sdg_service.py
    backend/app/api/v1/sdg.py
    backend/app/main.py
  </files>
  <action>
    Implement public directory/initiative search endpoints and authenticated submission/update/delete endpoints with strict role and ownership boundaries.

    Steps:
    1. Create `backend/app/schemas/sdg.py`:
       - Literal types `SDGSector`, `SDGFocusArea`, `SDGVerificationStatus`, `SDGCollaborationType`, `SDGCollaborationStatus`.
       - `SDGPartnerCreate`, `SDGPartnerUpdate`, `SDGPartnerResponse`, `SDGPartnerDetailResponse` (includes `collaborations`), `SDGFacetsResponse`, `SDGPartnerListResponse`.
       - `SDGCollaborationCreate`, `SDGCollaborationUpdate`, `SDGCollaborationResponse` (includes optional `partner_organization_name`), `SDGCollaborationListResponse`.
       - Validate `website_url` / `external_url` begin with `http://` or `https://` when non-null.
    2. Create `backend/app/services/sdg_service.py`:
       - Define `SDGNotFoundError(LookupError)` (`404`), `SDGOwnershipError(PermissionError)` (`403`), and `SDGValidationError(ValueError)` (`422`).
       - `list_sdg_partners(...)`: filter by `q` (escaped LIKE across `organization_name`, `description`, `city`, `country`), `sector`, `sdg_focus_area`, `country`, `verification_status`, `include_samples` (default `True`), pagination (`limit`, `offset`), and compute `available_facets`.
       - `get_sdg_partner_detail(db, partner_id)`: `404` if missing; includes attached `collaborations`.
       - `create_sdg_partner(db, current_user, payload)`: set `owner_user_id = current_user.id`, `is_seed_sample = False`, and force `verification_status = "pending"` unless `current_user.role == "admin"` (so partners cannot self-verify).
       - `update_sdg_partner(db, current_user, partner_id, payload)`: `404` if missing; `403` if `current_user.role != "admin"` and `partner.owner_user_id != current_user.id`; strip/ignore verification status escalation for non-admins.
       - `list_sdg_collaborations(...)`: filter by `q`, `sector`, `sdg_focus_area`, `collaboration_type`, `status`, `partner_id`, `include_samples`, `limit`, `offset`.
       - `create_sdg_collaboration(db, current_user, payload)`: if `partner_id` is provided, verify partner exists (`404`) and if `current_user.role != "admin"`, verify `partner.owner_user_id == current_user.id` (`403`); set `created_by_user_id = current_user.id`, `is_seed_sample = False`.
       - `update_sdg_collaboration` & `delete_sdg_collaboration`: `404` if missing; `403` if `current_user.role != "admin"` and `collab.created_by_user_id != current_user.id`.
    3. Create `backend/app/api/v1/sdg.py` (`router = APIRouter()`):
       - Public `GET /partners`, `GET /partners/{partner_id}`, `GET /collaborations`.
       - `POST /partners` (`201`) -> `Depends(require_roles("partner", "admin"))`.
       - `PATCH /partners/{partner_id}` -> `Depends(get_current_user)`.
       - `POST /collaborations` (`201`) -> `Depends(get_current_user)` (allows `user`, `partner`, `admin` to publish collaboration requests).
       - `PATCH /collaborations/{collab_id}` & `DELETE /collaborations/{collab_id}` (`204`) -> `Depends(get_current_user)`.
    4. Mount `sdg_router` in `backend/app/main.py` at `prefix="/api/v1/sdg", tags=["sdg"]`.

    AVOID: Letting a `partner` account mark its own organization `"verified"` or attach a collaboration post to another organization's `partner_id`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import json; from app.main import app; schema = app.openapi(); paths = set(schema['paths'].keys()); required = {'/api/v1/sdg/partners', '/api/v1/sdg/partners/{partner_id}', '/api/v1/sdg/collaborations', '/api/v1/sdg/collaborations/{collab_id}'}; assert required.issubset(paths), paths; assert 'VoltPath AI' not in json.dumps(schema); print('SDG_OPENAPI_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All `/api/v1/sdg/*` endpoints are registered in `app.openapi()['paths']` with strict role and ownership checks.
  </done>
</task>

<task type="auto">
  <name>Write pytest integration tests for /api/v1/sdg/* and run full backend test suite</name>
  <files>
    backend/tests/test_sdg_api.py
  </files>
  <action>
    Write integration tests in `backend/tests/test_sdg_api.py` covering public search/filtering, partner registration RBAC, collaboration creation, ownership enforcement, and admin override.

    Steps:
    1. Set up isolated Alembic-migrated SQLite DB seeded with `seed_sdg_hub(session)` plus helper accounts (`user`, `partner1`, `partner2`, `admin`).
    2. Verify public `GET /api/v1/sdg/partners` & `GET /api/v1/sdg/collaborations` work unauthenticated, return seeded sample records (`is_seed_sample=True`), and accurately filter by `sector`, `sdg_focus_area`, `country`, `status`, and keyword `q`.
    3. Verify `POST /api/v1/sdg/partners`:
       - Unauthenticated -> `401`
       - Regular `user` -> `403`
       - `partner1` -> `201` with `verification_status == "pending"` and `is_seed_sample == False`
       - `partner2` attempting `PATCH /api/v1/sdg/partners/{id}` on `partner1`'s profile -> `403`
       - `admin` can update or create partners.
    4. Verify `POST/PATCH/DELETE /api/v1/sdg/collaborations`:
       - Unauthenticated -> `401`
       - `user` can submit an open collaboration request without `partner_id` -> `201`
       - `user` or `partner2` attempting to submit with `partner1`'s `partner_id` -> `403`
       - `partner2` attempting `PATCH` or `DELETE` on `partner1`/`user`'s collaboration -> `403`, while creator and `admin` succeed.
    5. Run `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `backend/tests/test_sdg_api.py` and all Phase 1–5 backend tests pass inside `backend/.venv`.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] Curated sample SDG 17 seed loads idempotently into `sdg_partners` and `sdg_collaborations` with `is_seed_sample=True`
- [ ] Public directory & initiative endpoints filter cleanly by sector, SDG 17 focus area, country, and keyword
- [ ] Write endpoints enforce authentication (`401`), role checks (`403` for regular user creating partner org), and ownership boundaries (`403` cross-owner edits/deletes)

## Success Criteria
- [ ] `app.openapi()['paths']` includes `/api/v1/sdg/partners` and `/api/v1/sdg/collaborations`
- [ ] `pytest tests -v` passes with zero regressions
