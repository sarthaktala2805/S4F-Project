"""Integration tests for curated Global EV seed validation, nullability, and idempotency."""

from __future__ import annotations

from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from pydantic import ValidationError
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import create_engine_for_url
from app.models.vehicle import (
    PROVENANCE_SOURCE_TYPES,
    VEHICLE_CATEGORIES,
    Vehicle,
    VehicleSpecProvenance,
)
from app.seeds import (
    DEFAULT_SEED_PATH,
    TRACKED_SPEC_FIELDS,
    SeedSummary,
    load_and_validate_seed,
    seed_ev_catalog,
)

BACKEND_DIR = Path(__file__).resolve().parents[1]
ALEMBIC_INI_PATH = BACKEND_DIR / "alembic.ini"


def _make_alembic_config() -> Config:
    """Build an Alembic Config anchored to backend/alembic.ini."""
    return Config(str(ALEMBIC_INI_PATH))


@pytest.fixture()
def migrated_sqlite_session(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Session:
    """Create an isolated Alembic-migrated SQLite database and yield a Session."""
    db_url = f"sqlite:///{(tmp_path / 'test_ev_seed.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            yield session
    finally:
        engine.dispose()


def _load_raw_seed_payload() -> dict[str, Any]:
    return json.loads(DEFAULT_SEED_PATH.read_text(encoding="utf-8"))


def test_curated_seed_covers_all_eight_categories_with_at_least_two_per_category() -> None:
    """Default seed JSON validates and provides >= 2 EVs in every required category."""
    catalog = load_and_validate_seed()

    assert len(catalog.vehicles) >= 16
    category_counts = Counter(vehicle.category for vehicle in catalog.vehicles)
    assert set(category_counts.keys()) == set(VEHICLE_CATEGORIES)
    for category in VEHICLE_CATEGORIES:
        assert category_counts[category] >= 2, f"Expected >= 2 vehicles in {category}"

    raw_text = DEFAULT_SEED_PATH.read_text(encoding="utf-8")
    assert "VoltPath AI" not in raw_text


def test_seed_preserves_nulls_and_full_per_spec_provenance_in_sqlite(
    migrated_sqlite_session: Session,
) -> None:
    """Seeding stores real nulls in SQLite and enforces per-spec provenance on every field."""
    summary = seed_ev_catalog(migrated_sqlite_session)
    assert isinstance(summary, SeedSummary)
    assert summary.created_vehicles >= 16
    assert summary.updated_vehicles == 0
    assert summary.total_vehicles == summary.created_vehicles
    assert summary.provenance_records_upserted == summary.total_vehicles * len(TRACKED_SPEC_FIELDS)

    vehicles = migrated_sqlite_session.scalars(select(Vehicle)).all()
    assert len(vehicles) == summary.total_vehicles

    assert any(v.drag_coefficient is None for v in vehicles)
    assert any(v.max_dc_kw is None for v in vehicles)
    assert any(v.drag_coefficient is not None for v in vehicles)
    assert any(v.usable_battery_kwh is not None for v in vehicles)
    assert any(v.usable_battery_kwh is None for v in vehicles)

    unavailable_count = 0
    for vehicle in vehicles:
        assert vehicle.category in VEHICLE_CATEGORIES
        assert vehicle.model_3d_category == vehicle.category
        assert vehicle.is_generic_3d_fallback is True
        assert len(vehicle.provenance_records) == len(TRACKED_SPEC_FIELDS)

        prov_by_field = {row.field_name: row for row in vehicle.provenance_records}
        assert set(prov_by_field.keys()) == set(TRACKED_SPEC_FIELDS)

        for field_name in TRACKED_SPEC_FIELDS:
            spec_value = getattr(vehicle, field_name)
            prov = prov_by_field[field_name]
            if spec_value is None:
                assert prov.provenance_status in {"unknown", "unavailable"}
                if prov.provenance_status == "unavailable":
                    unavailable_count += 1
            else:
                assert prov.provenance_status in {"verified", "estimated"}
                assert prov.source_url is not None
                assert prov.source_url.startswith(("http://", "https://"))
                assert prov.source_type in PROVENANCE_SOURCE_TYPES
                assert prov.market_country is not None
                assert prov.model_year is not None
                assert prov.last_verified_at is not None

    assert unavailable_count >= 1


def test_seed_ev_catalog_is_idempotent_across_repeated_runs(
    migrated_sqlite_session: Session,
) -> None:
    """Repeated seed runs update in place without creating duplicate vehicles or provenance rows."""
    first = seed_ev_catalog(migrated_sqlite_session)
    expected_count = first.total_vehicles
    expected_provenance_count = expected_count * len(TRACKED_SPEC_FIELDS)

    assert first.created_vehicles == expected_count
    assert first.updated_vehicles == 0

    second = seed_ev_catalog(migrated_sqlite_session)
    assert second.created_vehicles == 0
    assert second.updated_vehicles == expected_count
    assert second.total_vehicles == expected_count
    assert second.provenance_records_upserted == expected_provenance_count

    db_vehicle_count = migrated_sqlite_session.scalar(
        select(func.count()).select_from(Vehicle)
    )
    db_prov_count = migrated_sqlite_session.scalar(
        select(func.count()).select_from(VehicleSpecProvenance)
    )
    assert db_vehicle_count == expected_count
    assert db_prov_count == expected_provenance_count


def test_seed_idempotency_handles_nullable_natural_key_columns(
    migrated_sqlite_session: Session,
    tmp_path: Path,
) -> None:
    """Natural key lookup uses IS NULL cleanly so nullable variant/year/country never duplicate."""
    payload = _load_raw_seed_payload()
    payload["vehicles"][0]["variant"] = None
    payload["vehicles"][0]["model_year"] = None
    payload["vehicles"][0]["market_country"] = None

    custom_seed_path = tmp_path / "nullable_natural_key_seed.json"
    custom_seed_path.write_text(json.dumps(payload), encoding="utf-8")

    first = seed_ev_catalog(migrated_sqlite_session, seed_path=custom_seed_path)
    second = seed_ev_catalog(migrated_sqlite_session, seed_path=custom_seed_path)

    assert first.created_vehicles == len(payload["vehicles"])
    assert second.created_vehicles == 0
    assert second.updated_vehicles == len(payload["vehicles"])
    assert second.total_vehicles == first.total_vehicles


@pytest.mark.parametrize(
    "case_name",
    [
        "null_field_marked_verified",
        "null_field_marked_estimated",
        "populated_field_missing_source_url",
        "populated_field_marked_unknown",
        "populated_field_missing_source_type",
        "missing_category_from_catalog",
        "invalid_category_enum",
        "invalid_provenance_status_enum",
        "duplicate_provenance_field",
        "missing_provenance_field",
    ],
)
def test_load_and_validate_seed_rejects_invalid_or_fabricated_provenance(
    tmp_path: Path,
    case_name: str,
) -> None:
    """Negative invariant checks reject fabricated, incomplete, or malformed seed files."""
    payload = deepcopy(_load_raw_seed_payload())
    first_vehicle = payload["vehicles"][0]
    prov_map = {item["field_name"]: item for item in first_vehicle["provenance"]}

    if case_name == "null_field_marked_verified":
        first_vehicle["drag_coefficient"] = None
        prov_map["drag_coefficient"]["provenance_status"] = "verified"
    elif case_name == "null_field_marked_estimated":
        first_vehicle["drag_coefficient"] = None
        prov_map["drag_coefficient"]["provenance_status"] = "estimated"
    elif case_name == "populated_field_missing_source_url":
        first_vehicle["battery_capacity_kwh"] = 50.0
        prov_map["battery_capacity_kwh"]["provenance_status"] = "verified"
        prov_map["battery_capacity_kwh"]["source_url"] = None
    elif case_name == "populated_field_marked_unknown":
        first_vehicle["battery_capacity_kwh"] = 50.0
        prov_map["battery_capacity_kwh"]["provenance_status"] = "unknown"
    elif case_name == "populated_field_missing_source_type":
        first_vehicle["battery_capacity_kwh"] = 50.0
        prov_map["battery_capacity_kwh"]["provenance_status"] = "verified"
        prov_map["battery_capacity_kwh"]["source_type"] = None
    elif case_name == "missing_category_from_catalog":
        payload["vehicles"] = [v for v in payload["vehicles"] if v["category"] != "pickup"]
    elif case_name == "invalid_category_enum":
        first_vehicle["category"] = "spaceship"
        first_vehicle["model_3d_category"] = "spaceship"
    elif case_name == "invalid_provenance_status_enum":
        prov_map["battery_capacity_kwh"]["provenance_status"] = "guessed"
    elif case_name == "duplicate_provenance_field":
        first_vehicle["provenance"].append(deepcopy(prov_map["battery_capacity_kwh"]))
    elif case_name == "missing_provenance_field":
        first_vehicle["provenance"] = [
            item for item in first_vehicle["provenance"] if item["field_name"] != "frontal_area_m2"
        ]
    else:  # pragma: no cover - defensive guard
        raise AssertionError(f"Unhandled test case {case_name}")

    bad_path = tmp_path / f"bad_{case_name}.json"
    bad_path.write_text(json.dumps(payload), encoding="utf-8")

    with pytest.raises((ValidationError, ValueError)):
        load_and_validate_seed(bad_path)
