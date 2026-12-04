"""Tests for curated sample SDG 17 seed schema validation, idempotency, and CLI."""

from __future__ import annotations

from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
from typing import Any

from alembic import command
from alembic.config import Config
import pytest
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import create_engine_for_url
from app.models.sdg import (
    SDG_COLLAB_TYPES,
    SDG_FOCUS_AREAS,
    SDG_SECTORS,
    SDGCollaboration,
    SDGPartner,
)
from app.seeds import (
    DEFAULT_SDG_SEED_PATH,
    SDGSeedSummary,
    load_and_validate_sdg_seed,
    seed_sdg_hub,
)

BACKEND_DIR = Path(__file__).resolve().parents[1]
ALEMBIC_INI_PATH = BACKEND_DIR / "alembic.ini"


@pytest.fixture()
def migrated_sqlite_session(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Session:
    """Create an isolated Alembic-migrated SQLite database and yield a Session."""
    db_url = f"sqlite:///{(tmp_path / 'test_sdg_seed.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(Config(str(ALEMBIC_INI_PATH)), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            yield session
    finally:
        engine.dispose()


def _load_raw_sdg_seed() -> dict[str, Any]:
    return json.loads(DEFAULT_SDG_SEED_PATH.read_text(encoding="utf-8"))


def test_curated_sdg_seed_covers_all_sectors_focus_areas_and_sample_disclosure() -> None:
    """Default SDG 17 seed validates, preserves VoltPath branding, and honestly marks samples."""
    raw_text = DEFAULT_SDG_SEED_PATH.read_text(encoding="utf-8")
    assert "VoltPath AI" not in raw_text

    catalog = load_and_validate_sdg_seed()
    assert 8 <= len(catalog.partners) <= 12
    assert 6 <= len(catalog.collaborations) <= 10

    partner_sectors = {partner.sector for partner in catalog.partners}
    assert set(SDG_SECTORS) <= partner_sectors

    all_focus_areas = {partner.sdg_focus_area for partner in catalog.partners} | {
        collab.sdg_focus_area for collab in catalog.collaborations
    }
    assert set(SDG_FOCUS_AREAS) <= all_focus_areas

    collab_types = {collab.collaboration_type for collab in catalog.collaborations}
    assert set(SDG_COLLAB_TYPES) <= collab_types

    countries = {partner.country for partner in catalog.partners}
    assert "India" in countries
    assert len(countries) >= 2

    for partner in catalog.partners:
        assert partner.is_seed_sample is True
        assert "sample" in partner.description.lower()

    for collab in catalog.collaborations:
        assert collab.is_seed_sample is True
        assert "sample" in collab.summary.lower()


@pytest.mark.parametrize(
    "case_name",
    [
        "invalid_partner_sector",
        "invalid_partner_focus_area",
        "partner_is_seed_sample_false",
        "collab_is_seed_sample_false",
        "invalid_collab_type",
        "invalid_website_url",
        "invalid_external_url",
        "unknown_partner_reference",
        "duplicate_partner_key",
        "duplicate_collab_key",
        "extra_unknown_field",
    ],
)
def test_load_and_validate_sdg_seed_rejects_invalid_entries(
    tmp_path: Path,
    case_name: str,
) -> None:
    """Seed validator strictly rejects bad enums, URLs, sample flags, duplicates, and extras."""
    payload = deepcopy(_load_raw_sdg_seed())
    first_partner = payload["partners"][0]
    first_collab = payload["collaborations"][0]

    if case_name == "invalid_partner_sector":
        first_partner["sector"] = "oil_refinery"
    elif case_name == "invalid_partner_focus_area":
        first_partner["sdg_focus_area"] = "unrelated_topic"
    elif case_name == "partner_is_seed_sample_false":
        first_partner["is_seed_sample"] = False
    elif case_name == "collab_is_seed_sample_false":
        first_collab["is_seed_sample"] = False
    elif case_name == "invalid_collab_type":
        first_collab["collaboration_type"] = "commercial_ad"
    elif case_name == "invalid_website_url":
        first_partner["website_url"] = "javascript:alert(1)"
    elif case_name == "invalid_external_url":
        first_collab["external_url"] = "ftp://example.org/file"
    elif case_name == "unknown_partner_reference":
        first_collab["partner_organization_name"] = "Nonexistent Partner Org"
    elif case_name == "duplicate_partner_key":
        payload["partners"].append(deepcopy(first_partner))
    elif case_name == "duplicate_collab_key":
        payload["collaborations"].append(deepcopy(first_collab))
    elif case_name == "extra_unknown_field":
        first_partner["unexpected_field"] = "forbidden"
    else:  # pragma: no cover
        raise AssertionError(f"Unhandled case {case_name}")

    bad_path = tmp_path / f"bad_sdg_seed_{case_name}.json"
    bad_path.write_text(json.dumps(payload), encoding="utf-8")

    with pytest.raises((ValidationError, ValueError)):
        load_and_validate_sdg_seed(bad_path)


def test_seed_sdg_hub_idempotent_on_isolated_sqlite(
    migrated_sqlite_session: Session,
) -> None:
    """Running seed_sdg_hub twice upserts without duplicates and links partner IDs."""
    first = seed_sdg_hub(migrated_sqlite_session)
    assert isinstance(first, SDGSeedSummary)
    assert first.created_partners >= 8
    assert first.updated_partners == 0
    assert first.total_partners == first.created_partners
    assert first.created_collaborations >= 6
    assert first.updated_collaborations == 0
    assert first.total_collaborations == first.created_collaborations

    second = seed_sdg_hub(migrated_sqlite_session)
    assert second.created_partners == 0
    assert second.updated_partners == first.total_partners
    assert second.total_partners == first.total_partners
    assert second.created_collaborations == 0
    assert second.updated_collaborations == first.total_collaborations
    assert second.total_collaborations == first.total_collaborations

    db_partner_count = migrated_sqlite_session.scalar(
        select(func.count()).select_from(SDGPartner)
    )
    db_collab_count = migrated_sqlite_session.scalar(
        select(func.count()).select_from(SDGCollaboration)
    )
    assert db_partner_count == first.total_partners
    assert db_collab_count == first.total_collaborations

    partners = migrated_sqlite_session.scalars(select(SDGPartner)).all()
    assert all(partner.is_seed_sample is True for partner in partners)

    collaborations = migrated_sqlite_session.scalars(select(SDGCollaboration)).all()
    assert all(collab.is_seed_sample is True for collab in collaborations)
    linked = [collab for collab in collaborations if collab.partner_id is not None]
    unlinked = [collab for collab in collaborations if collab.partner_id is None]
    assert len(linked) >= 5
    assert len(unlinked) >= 1


def test_sdg_seed_cli_help_runs_cleanly_without_runpy_warning() -> None:
    """`python -m app.seeds.sdg_seed_loader --help` exits 0 with zero RuntimeWarnings."""
    result = subprocess.run(
        [sys.executable, "-m", "app.seeds.sdg_seed_loader", "--help"],
        cwd=str(BACKEND_DIR),
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert "--seed-file" in result.stdout
    assert "RuntimeWarning" not in result.stderr
