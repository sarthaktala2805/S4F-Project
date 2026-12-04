"""Pydantic-validated, idempotent loader for the curated Global EV seed catalog."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.vehicle import (
    PROVENANCE_SOURCE_TYPES,
    PROVENANCE_STATUSES,
    VEHICLE_CATEGORIES,
    Vehicle,
    VehicleSpecProvenance,
)

DEFAULT_SEED_PATH = Path(__file__).resolve().parents[2] / "data" / "ev_seed.json"

TRACKED_SPEC_FIELDS: tuple[str, ...] = (
    "battery_capacity_kwh",
    "usable_battery_kwh",
    "claimed_range_km",
    "range_test_cycle",
    "motor_power_kw",
    "curb_weight_kg",
    "drag_coefficient",
    "frontal_area_m2",
    "max_ac_kw",
    "max_dc_kw",
    "supported_connectors",
)


def _to_utc_datetime(value: datetime | None) -> datetime | None:
    """Normalize naive or aware timestamps to timezone-aware UTC datetimes."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _is_valid_http_url(url: str) -> bool:
    """Return True when url uses an http:// or https:// scheme with a non-empty host."""
    lower = url.lower()
    if lower.startswith("https://"):
        return len(url) > len("https://")
    if lower.startswith("http://"):
        return len(url) > len("http://")
    return False


class SeedProvenanceEntry(BaseModel):
    """Per-specification verification metadata inside an EV seed entry."""

    model_config = ConfigDict(extra="forbid")

    field_name: str
    provenance_status: str
    source_url: str | None = None
    source_type: str | None = None
    market_country: str | None = None
    model_year: int | None = Field(default=None, ge=1990, le=2100)
    last_verified_at: datetime | None = None
    notes: str | None = None

    @field_validator("field_name")
    @classmethod
    def _validate_field_name(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in TRACKED_SPEC_FIELDS:
            raise ValueError(
                f"Unsupported provenance field_name {cleaned!r}; expected one of {TRACKED_SPEC_FIELDS}"
            )
        return cleaned

    @field_validator("provenance_status")
    @classmethod
    def _validate_provenance_status(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in PROVENANCE_STATUSES:
            raise ValueError(
                f"Invalid provenance_status {cleaned!r}; expected one of {PROVENANCE_STATUSES}"
            )
        return cleaned

    @field_validator("source_type")
    @classmethod
    def _validate_source_type(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if cleaned not in PROVENANCE_SOURCE_TYPES:
            raise ValueError(
                f"Invalid source_type {cleaned!r}; expected one of {PROVENANCE_SOURCE_TYPES}"
            )
        return cleaned

    @field_validator("source_url")
    @classmethod
    def _validate_source_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not _is_valid_http_url(cleaned):
            raise ValueError(
                f"source_url must start with http:// or https://, got {cleaned!r}"
            )
        return cleaned

    @field_validator("market_country", "notes")
    @classmethod
    def _strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("last_verified_at")
    @classmethod
    def _normalize_last_verified_at(cls, value: datetime | None) -> datetime | None:
        return _to_utc_datetime(value)


class SeedVehicleEntry(BaseModel):
    """Single EV entry with nullable technical specs and mandatory per-spec provenance."""

    model_config = ConfigDict(extra="forbid")

    make: str = Field(min_length=1, max_length=100)
    model: str = Field(min_length=1, max_length=120)
    variant: str | None = Field(default=None, max_length=120)
    model_year: int | None = Field(default=None, ge=1990, le=2100)
    market_country: str | None = Field(default=None, max_length=100)
    category: str

    battery_capacity_kwh: float | None = Field(default=None, gt=0)
    usable_battery_kwh: float | None = Field(default=None, gt=0)
    claimed_range_km: float | None = Field(default=None, gt=0)
    range_test_cycle: str | None = Field(default=None, max_length=32)
    motor_power_kw: float | None = Field(default=None, gt=0)
    curb_weight_kg: float | None = Field(default=None, gt=0)
    drag_coefficient: float | None = Field(default=None, gt=0)
    frontal_area_m2: float | None = Field(default=None, gt=0)
    max_ac_kw: float | None = Field(default=None, gt=0)
    max_dc_kw: float | None = Field(default=None, gt=0)
    supported_connectors: list[str] | dict[str, Any] | None = None

    model_3d_category: str
    model_3d_asset_url: str | None = Field(default=None, max_length=512)
    is_generic_3d_fallback: bool = True
    image_url: str | None = Field(default=None, max_length=1024)
    image_source_url: str | None = Field(default=None, max_length=1024)
    image_attribution: str | None = Field(default=None, max_length=512)
    image_license: str | None = Field(default=None, max_length=128)

    provenance: list[SeedProvenanceEntry]

    @field_validator("make", "model")
    @classmethod
    def _validate_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field must not be blank")
        return cleaned

    @field_validator("variant", "market_country", "range_test_cycle")
    @classmethod
    def _strip_optional_strings(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Optional string field cannot be empty string; use null instead")
        return cleaned

    @field_validator("category", "model_3d_category")
    @classmethod
    def _validate_category(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in VEHICLE_CATEGORIES:
            raise ValueError(
                f"Invalid vehicle category {cleaned!r}; expected one of {VEHICLE_CATEGORIES}"
            )
        return cleaned

    @field_validator("supported_connectors")
    @classmethod
    def _validate_connectors(
        cls,
        value: list[str] | dict[str, Any] | None,
    ) -> list[str] | dict[str, Any] | None:
        if value is None:
            return None
        if isinstance(value, list):
            cleaned = [str(item).strip() for item in value if str(item).strip()]
            if not cleaned or len(cleaned) != len(value):
                raise ValueError(
                    "supported_connectors list must be non-empty and contain non-blank strings"
                )
            return cleaned
        if not value:
            raise ValueError("supported_connectors dict must not be empty; use null instead")
        return value

    @field_validator("model_3d_asset_url")
    @classmethod
    def _validate_asset_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not (_is_valid_http_url(cleaned) or cleaned.startswith("/")):
            raise ValueError(
                f"model_3d_asset_url must be an http(s) URL or root-relative path, got {cleaned!r}"
            )
        return cleaned

    @field_validator("provenance", mode="before")
    @classmethod
    def _normalize_provenance_map(cls, value: Any) -> Any:
        if isinstance(value, dict):
            normalized: list[dict[str, Any]] = []
            for key, item in value.items():
                if not isinstance(item, dict):
                    raise ValueError("Provenance map values must be JSON objects")
                entry_dict = dict(item)
                if "field_name" in entry_dict and entry_dict["field_name"] != key:
                    raise ValueError(
                        f"Provenance key {key!r} mismatches field_name {entry_dict['field_name']!r}"
                    )
                entry_dict.setdefault("field_name", key)
                normalized.append(entry_dict)
            return normalized
        return value

    @model_validator(mode="after")
    def _enforce_zero_invented_values_invariant(self) -> "SeedVehicleEntry":
        seen_fields: set[str] = set()
        prov_by_field: dict[str, SeedProvenanceEntry] = {}

        for entry in self.provenance:
            if entry.field_name in seen_fields:
                raise ValueError(
                    f"Duplicate provenance entry for field {entry.field_name!r} on {self.make} {self.model}"
                )
            seen_fields.add(entry.field_name)
            prov_by_field[entry.field_name] = entry

        missing_fields = set(TRACKED_SPEC_FIELDS) - seen_fields
        if missing_fields:
            raise ValueError(
                f"Missing provenance entries for {sorted(missing_fields)} on {self.make} {self.model}"
            )

        for field_name in TRACKED_SPEC_FIELDS:
            spec_value = getattr(self, field_name)
            prov = prov_by_field[field_name]

            if spec_value is None:
                if prov.provenance_status not in {"unknown", "unavailable"}:
                    raise ValueError(
                        f"Null specification {field_name!r} on {self.make} {self.model} cannot have "
                        f"provenance_status={prov.provenance_status!r}; must be 'unknown' or 'unavailable'"
                    )
            else:
                if prov.provenance_status not in {"verified", "estimated"}:
                    raise ValueError(
                        f"Populated specification {field_name!r} on {self.make} {self.model} cannot have "
                        f"provenance_status={prov.provenance_status!r}; must be 'verified' or 'estimated'"
                    )
                missing_meta = [
                    meta_name
                    for meta_name in (
                        "source_url",
                        "source_type",
                        "market_country",
                        "model_year",
                        "last_verified_at",
                    )
                    if getattr(prov, meta_name) is None
                ]
                if missing_meta:
                    raise ValueError(
                        f"Populated specification {field_name!r} on {self.make} {self.model} is missing "
                        f"required provenance metadata: {missing_meta}"
                    )

        if (
            self.battery_capacity_kwh is not None
            and self.usable_battery_kwh is not None
            and self.usable_battery_kwh > self.battery_capacity_kwh
        ):
            raise ValueError(
                f"usable_battery_kwh ({self.usable_battery_kwh}) cannot exceed "
                f"battery_capacity_kwh ({self.battery_capacity_kwh}) on {self.make} {self.model}"
            )

        return self

    def natural_key(self) -> tuple[str, str, str | None, int | None, str | None, str]:
        """Return the composite natural identifier tuple for idempotent upserts."""
        return (
            self.make,
            self.model,
            self.variant,
            self.model_year,
            self.market_country,
            self.category,
        )


class SeedCatalog(BaseModel):
    """Top-level curated EV catalog container validated before database persistence."""

    model_config = ConfigDict(extra="forbid")

    version: str = Field(min_length=1)
    verified_at: datetime
    vehicles: list[SeedVehicleEntry] = Field(min_length=1)

    @field_validator("verified_at")
    @classmethod
    def _normalize_verified_at(cls, value: datetime) -> datetime:
        normalized = _to_utc_datetime(value)
        assert normalized is not None
        return normalized

    @model_validator(mode="after")
    def _validate_catalog_coverage_and_uniqueness(self) -> "SeedCatalog":
        present_categories = {vehicle.category for vehicle in self.vehicles}
        missing_categories = set(VEHICLE_CATEGORIES) - present_categories
        if missing_categories:
            raise ValueError(
                f"Seed catalog must represent all 8 categories; missing {sorted(missing_categories)}"
            )

        seen_keys: set[tuple[str, str, str | None, int | None, str | None, str]] = set()
        for vehicle in self.vehicles:
            key = vehicle.natural_key()
            if key in seen_keys:
                raise ValueError(f"Duplicate vehicle natural key in seed catalog: {key}")
            seen_keys.add(key)

        return self


@dataclass(frozen=True)
class SeedSummary:
    """Summary counts returned by seed_ev_catalog."""

    created_vehicles: int
    updated_vehicles: int
    total_vehicles: int
    provenance_records_upserted: int


def load_and_validate_seed(seed_path: Path | None = None) -> SeedCatalog:
    """Read and strictly validate the Global EV seed JSON file."""
    target_path = seed_path or DEFAULT_SEED_PATH
    raw_text = target_path.read_text(encoding="utf-8")
    payload = json.loads(raw_text)
    return SeedCatalog.model_validate(payload)


def _find_vehicle_by_natural_key(
    db: Session,
    entry: SeedVehicleEntry,
) -> Vehicle | None:
    """Find an existing Vehicle matching the nullable-aware natural key."""
    stmt = select(Vehicle).where(
        Vehicle.make == entry.make,
        Vehicle.model == entry.model,
        Vehicle.variant.is_(None) if entry.variant is None else Vehicle.variant == entry.variant,
        Vehicle.model_year.is_(None)
        if entry.model_year is None
        else Vehicle.model_year == entry.model_year,
        Vehicle.market_country.is_(None)
        if entry.market_country is None
        else Vehicle.market_country == entry.market_country,
        Vehicle.category == entry.category,
    )
    return db.scalars(stmt).one_or_none()


def seed_ev_catalog(
    db: Session,
    seed_path: Path | None = None,
) -> SeedSummary:
    """Validate and idempotently upsert EV catalog entries and provenance rows."""
    catalog = load_and_validate_seed(seed_path)

    created_vehicles = 0
    updated_vehicles = 0
    provenance_records_upserted = 0

    for entry in catalog.vehicles:
        vehicle = _find_vehicle_by_natural_key(db, entry)

        if vehicle is None:
            vehicle = Vehicle(
                make=entry.make,
                model=entry.model,
                variant=entry.variant,
                model_year=entry.model_year,
                market_country=entry.market_country,
                category=entry.category,
                model_3d_category=entry.model_3d_category,
                model_3d_asset_url=entry.model_3d_asset_url,
                is_generic_3d_fallback=entry.is_generic_3d_fallback,
                image_url=entry.image_url,
                image_source_url=entry.image_source_url,
                image_attribution=entry.image_attribution,
                image_license=entry.image_license,
            )
            for field_name in TRACKED_SPEC_FIELDS:
                setattr(vehicle, field_name, getattr(entry, field_name))
            db.add(vehicle)
            db.flush()
            created_vehicles += 1
        else:
            for field_name in TRACKED_SPEC_FIELDS:
                setattr(vehicle, field_name, getattr(entry, field_name))
            vehicle.model_3d_category = entry.model_3d_category
            vehicle.model_3d_asset_url = entry.model_3d_asset_url
            vehicle.is_generic_3d_fallback = entry.is_generic_3d_fallback
            vehicle.image_url = entry.image_url
            vehicle.image_source_url = entry.image_source_url
            vehicle.image_attribution = entry.image_attribution
            vehicle.image_license = entry.image_license
            updated_vehicles += 1

        existing_provenance = {
            row.field_name: row
            for row in db.scalars(
                select(VehicleSpecProvenance).where(
                    VehicleSpecProvenance.vehicle_id == vehicle.id
                )
            )
        }

        for prov_entry in entry.provenance:
            normalized_verified_at = _to_utc_datetime(prov_entry.last_verified_at)
            prov_row = existing_provenance.get(prov_entry.field_name)
            if prov_row is None:
                prov_row = VehicleSpecProvenance(
                    vehicle_id=vehicle.id,
                    field_name=prov_entry.field_name,
                    provenance_status=prov_entry.provenance_status,
                    source_url=prov_entry.source_url,
                    source_type=prov_entry.source_type,
                    market_country=prov_entry.market_country,
                    model_year=prov_entry.model_year,
                    last_verified_at=normalized_verified_at,
                    notes=prov_entry.notes,
                )
                db.add(prov_row)
            else:
                prov_row.provenance_status = prov_entry.provenance_status
                prov_row.source_url = prov_entry.source_url
                prov_row.source_type = prov_entry.source_type
                prov_row.market_country = prov_entry.market_country
                prov_row.model_year = prov_entry.model_year
                prov_row.last_verified_at = normalized_verified_at
                prov_row.notes = prov_entry.notes
            provenance_records_upserted += 1

    db.commit()
    total_vehicles = db.scalar(select(func.count()).select_from(Vehicle)) or 0
    return SeedSummary(
        created_vehicles=created_vehicles,
        updated_vehicles=updated_vehicles,
        total_vehicles=total_vehicles,
        provenance_records_upserted=provenance_records_upserted,
    )


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint to seed the configured database with the Global EV catalog."""
    parser = argparse.ArgumentParser(
        description="Validate and idempotently seed the VoltPath Global EV catalog."
    )
    parser.add_argument(
        "--seed-file",
        type=Path,
        default=None,
        help="Optional path to a seed JSON file (defaults to backend/data/ev_seed.json).",
    )
    args = parser.parse_args(argv)

    with SessionLocal() as db:
        summary = seed_ev_catalog(db, seed_path=args.seed_file)

    print(
        f"SEED_SUMMARY created={summary.created_vehicles} "
        f"updated={summary.updated_vehicles} "
        f"total={summary.total_vehicles} "
        f"provenance={summary.provenance_records_upserted}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
