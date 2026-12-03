---
phase: 3
plan: 02
wave: 2
depends_on: ["01"]
files_modified:
  - backend/requirements.txt
  - backend/app/models/ml_model.py
  - backend/app/models/__init__.py
  - backend/alembic/versions/0002_add_ml_models_table.py
  - backend/tests/test_migrations_and_models.py
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Python 3.14 ML dependencies (numpy, pandas, scikit-learn, joblib, openpyxl) are declared in backend/requirements.txt and installed cleanly in backend/.venv"
    - "ml_models SQLAlchemy ORM model stores version, algorithm, training_dataset_name, training_dataset_license, covered_categories, real_validation_metrics, limitations_disclosure, artifact_path, is_active, trained_at"
    - "Alembic migration 0002 (revises 0001) creates and downgrades ml_models cleanly on SQLite and generates valid PostgreSQL DDL (using sa.false() boolean defaults, zero DEFAULT 0/1)"
    - "Local backend/voltpath.db upgrades cleanly to 0002 (head) with zero Alembic schema drift"
  artifacts:
    - path: "backend/requirements.txt"
      provides: "ML dependencies (numpy, pandas, scikit-learn, joblib, openpyxl) compatible with Python 3.14"
    - path: "backend/app/models/ml_model.py"
      provides: "MLModel ORM table for empirical ML model registry and real validation metrics"
    - path: "backend/app/models/__init__.py"
      provides: "Exports MLModel onto Base.metadata for Alembic autogenerate and drift detection"
    - path: "backend/alembic/versions/0002_add_ml_models_table.py"
      provides: "Alembic revision 0002 creating ml_models table and unique version index"
    - path: "backend/tests/test_migrations_and_models.py"
      provides: "Updated Alembic upgrade/check/downgrade and PostgreSQL DDL compilation tests covering ml_models"
  key_links:
    - from: "backend/app/models/__init__.py"
      to: "backend/app/models/ml_model.py"
      via: "Exporting MLModel so alembic/env.py registers ml_models on Base.metadata"
    - from: "backend/alembic/versions/0002_add_ml_models_table.py"
      to: "backend/app/models/ml_model.py"
      via: "Revision 0002 schema matching MLModel columns, constraints, and boolean defaults"
---

# Plan 3.02: Milestone 3B — ML Stack Dependencies, `ml_models` ORM & Alembic Migration `0002`

## Objective
Install the Python 3.14-compatible ML dependencies (`numpy`, `pandas`, `scikit-learn`, `joblib`, `openpyxl`), implement the `MLModel` SQLAlchemy ORM model (`ml_models`), author Alembic migration `0002`, and verify clean schema lifecycle (`upgrade`, `check`, `downgrade`, `re-upgrade`) and PostgreSQL DDL portability via `pytest`.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- backend/requirements.txt
- backend/app/models/__init__.py
- backend/app/db/base.py
- backend/alembic/versions/0001_initial_core_schema.py
- backend/tests/test_migrations_and_models.py

## Tasks

<task type="auto">
  <name>Add Python ML dependencies, create MLModel ORM model, and author Alembic migration 0002</name>
  <files>
    backend/requirements.txt
    backend/app/models/ml_model.py
    backend/app/models/__init__.py
    backend/alembic/versions/0002_add_ml_models_table.py
  </files>
  <action>
    Update `backend/requirements.txt`, install ML packages into `backend/.venv`, create the `MLModel` ORM class, and write Alembic revision `0002`.

    Steps:
    1. Append `numpy>=2.2.0,<3.0.0`, `pandas>=2.2.0,<4.0.0`, `scikit-learn>=1.6.0,<2.0.0`, `joblib>=1.4.0,<2.0.0`, and `openpyxl>=3.1.0,<4.0.0` (required for reading authentic `gsoh/VED` `.xlsx` static data files) to `backend/requirements.txt` and install them into `backend/.venv` using `.\.venv\Scripts\python.exe -m pip install -r requirements.txt`.
    2. Create `backend/app/models/ml_model.py` defining `MLModel(Base)` (`__tablename__ = "ml_models"`):
       - `id: Mapped[int]` (`Integer`, primary key, autoincrement)
       - `version: Mapped[str]` (`String(64)`, unique=True, index=True, nullable=False)
       - `algorithm: Mapped[str]` (`String(128)`, nullable=False)
       - `training_dataset_name: Mapped[str]` (`String(255)`, nullable=False)
       - `training_dataset_license: Mapped[str]` (`String(512)`, nullable=False)
       - `covered_categories: Mapped[list[str]]` (`JSON`, nullable=False)
       - `real_validation_metrics: Mapped[dict[str, Any]]` (`JSON`, nullable=False)
       - `limitations_disclosure: Mapped[str]` (`Text`, nullable=False)
       - `artifact_path: Mapped[str | None]` (`String(512)`, nullable=True)
       - `is_active: Mapped[bool]` (`Boolean`, nullable=False, `default=False`, `server_default=sa.false()`)
       - `trained_at: Mapped[datetime]` (`DateTime(timezone=True)`, nullable=False, `server_default=sa.func.now()`)
       - `created_at: Mapped[datetime]` (`DateTime(timezone=True)`, nullable=False, `server_default=sa.func.now()`)
    3. Export `MLModel` in `backend/app/models/__init__.py`.
    4. Create `backend/alembic/versions/0002_add_ml_models_table.py` (`revision: str = '0002'`, `down_revision: Union[str, Sequence[str], None] = '0001'`) creating `ml_models` with `op.f('pk_ml_models')`, `op.f('ix_ml_models_version')` (`unique=True`), and `server_default=sa.false()` on `is_active`, plus clean `downgrade()` dropping the index and table.
    5. Run `.\.venv\Scripts\python.exe -m alembic upgrade head` and `.\.venv\Scripts\python.exe -m alembic check` inside `backend/`.

    AVOID: Using `server_default="0"` or `Base.metadata.create_all()`; PostgreSQL DDL compilation requires `sa.false()` (`DEFAULT false`) and Alembic migration tracking.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -c "import numpy, pandas, sklearn, joblib, openpyxl; from app.models import MLModel; print('ML_ORM_AND_DEPS_OK')" ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m alembic upgrade head ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\.venv\Scripts\python.exe -m alembic check ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    ML dependencies import on Python 3.14.2, `MLModel` is exported on `Base.metadata`, and Alembic runs `0002 (head)` with zero schema drift.
  </done>
</task>

<task type="auto">
  <name>Extend migration and PostgreSQL DDL tests to cover ml_models and run full pytest suite</name>
  <files>
    backend/tests/test_migrations_and_models.py
  </files>
  <action>
    Update `backend/tests/test_migrations_and_models.py` so Alembic `0001 -> 0002 -> base -> head`, PostgreSQL DDL checks, and `MLModel` ORM defaults/uniqueness are thoroughly tested.

    Steps:
    1. Add `"ml_models"` to `EXPECTED_TABLES` in `backend/tests/test_migrations_and_models.py`.
    2. Assert expected `ml_models` columns (`version`, `algorithm`, `training_dataset_name`, `training_dataset_license`, `covered_categories`, `real_validation_metrics`, `limitations_disclosure`, `artifact_path`, `is_active`, `trained_at`) exist after `command.upgrade(cfg, "head")`.
    3. Assert PostgreSQL offline SQL output includes `CREATE TABLE ml_models` and `is_active BOOLEAN DEFAULT false NOT NULL` (still zero `DEFAULT 0`/`DEFAULT 1`).
    4. Add a test verifying `MLModel` inserts cleanly into SQLite with `is_active is False` default and enforces unique `version` constraint (`IntegrityError` on duplicate `version`).
    5. Run full `.\.venv\Scripts\python.exe -m pytest tests -v` inside `backend/`.

    AVOID: Altering `0001_initial_core_schema.py`; all `ml_models` changes belong in `0002_add_ml_models_table.py`.
  </action>
  <verify>
    Push-Location backend; try { .\.venv\Scripts\python.exe -m pytest tests -v ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    All tests in `tests/test_migrations_and_models.py` and the full backend `pytest` suite pass with zero regressions.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `numpy`, `pandas`, `scikit-learn`, `joblib`, and `openpyxl` are listed in `backend/requirements.txt` and import cleanly in `backend/.venv`
- [ ] `ml_models` ORM model and Alembic migration `0002` support SQLite & PostgreSQL DDL (`sa.false()`) with zero `alembic check` drift
- [ ] Full backend `pytest tests -v` passes

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
