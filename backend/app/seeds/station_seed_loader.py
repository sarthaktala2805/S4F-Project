"""Pydantic-validated, idempotent loader for the curated India EV charging station catalog."""

from __future__ import annotations

import argparse
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import math
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.station import (
    STATION_PROVENANCE_STATUSES,
    ChargingConnector,
    ChargingStation,
)

DEFAULT_STATION_SEED_PATH = Path(__file__).resolve().parents[2] / "data" / "india_stations_seed.json"

STATION_SEED_SOURCE_TYPES: tuple[str, ...] = (
    "operator_directory",
    "gov_portal",
    "open_dataset",
)

ALLOWED_STATIC_AVAILABILITY_STATUSES: tuple[str, ...] = (
    "unknown",
    "unavailable",
)

INDIA_LAT_MIN = 6.0
INDIA_LAT_MAX = 38.5
INDIA_LON_MIN = 68.0
INDIA_LON_MAX = 98.0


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


class SeedConnectorEntry(BaseModel):
    """Static charging connector bay specification for a seeded station."""

    model_config = ConfigDict(extra="forbid")

    connector_type: str = Field(min_length=1, max_length=64)
    power_kw: float | None = Field(default=None, gt=0)
    count: int | None = Field(default=None, ge=1)
    provenance_status: str = "unknown"

    @field_validator("connector_type")
    @classmethod
    def _validate_connector_type(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("connector_type must not be blank")
        return cleaned

    @field_validator("provenance_status")
    @classmethod
    def _validate_provenance_status(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in STATION_PROVENANCE_STATUSES:
            raise ValueError(
                f"Invalid connector provenance_status {cleaned!r}; "
                f"expected one of {STATION_PROVENANCE_STATUSES}"
            )
        return cleaned

    @model_validator(mode="after")
    def _validate_connector_provenance_consistency(self) -> "SeedConnectorEntry":
        if self.power_kw is None and self.count is None:
            if self.provenance_status not in {"unknown", "unavailable"}:
                raise ValueError(
                    f"Connector {self.connector_type!r} with null power_kw and count must have "
                    f"provenance_status in ('unknown', 'unavailable'), got {self.provenance_status!r}"
                )
        if self.provenance_status == "verified" and self.power_kw is None:
            raise ValueError(
                f"Connector {self.connector_type!r} marked 'verified' must specify power_kw"
            )
        return self


class SeedStationEntry(BaseModel):
    """Single India EV charging station with strict static-vs-live honesty checks."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=255)
    operator: str | None = Field(default=None, max_length=150)
    city: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, max_length=120)
    country: str = Field(default="India", min_length=1, max_length=100)
    latitude: float
    longitude: float
    address: str | None = None
    access_type: str | None = Field(default=None, max_length=64)

    static_provenance_status: str
    source_url: str | None = Field(default=None, max_length=1024)
    source_type: str | None = Field(default=None, max_length=64)
    last_verified_at: datetime | None = None

    availability_status: str = "unknown"
    is_live_verified: bool = False
    last_live_check_at: datetime | None = None

    connectors: list[SeedConnectorEntry] = Field(min_length=1)

    @field_validator("name", "country")
    @classmethod
    def _validate_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field must not be blank")
        return cleaned

    @field_validator("operator", "city", "state", "address", "access_type")
    @classmethod
    def _strip_optional_strings(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Optional string field cannot be empty string; use null instead")
        return cleaned

    @field_validator("static_provenance_status")
    @classmethod
    def _validate_static_provenance_status(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned not in STATION_PROVENANCE_STATUSES:
            raise ValueError(
                f"Invalid static_provenance_status {cleaned!r}; "
                f"expected one of {STATION_PROVENANCE_STATUSES}"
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

    @field_validator("source_type")
    @classmethod
    def _validate_source_type(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if cleaned not in STATION_SEED_SOURCE_TYPES:
            raise ValueError(
                f"Invalid source_type {cleaned!r}; expected one of {STATION_SEED_SOURCE_TYPES}"
            )
        return cleaned

    @field_validator("last_verified_at")
    @classmethod
    def _normalize_last_verified_at(cls, value: datetime | None) -> datetime | None:
        return _to_utc_datetime(value)

    @model_validator(mode="after")
    def _enforce_static_vs_live_and_india_bounds(self) -> "SeedStationEntry":
        if self.is_live_verified is not False:
            raise ValueError(
                f"Static seed station {self.name!r} must have is_live_verified=False"
            )
        if self.availability_status not in ALLOWED_STATIC_AVAILABILITY_STATUSES:
            raise ValueError(
                f"Static seed station {self.name!r} cannot have availability_status="
                f"{self.availability_status!r}; must be in {ALLOWED_STATIC_AVAILABILITY_STATUSES}"
            )
        if self.last_live_check_at is not None:
            raise ValueError(
                f"Static seed station {self.name!r} must have last_live_check_at=None"
            )

        if not (math.isfinite(self.latitude) and math.isfinite(self.longitude)):
            raise ValueError(
                f"Station {self.name!r} coordinates must be finite floats"
            )
        if not (
            INDIA_LAT_MIN <= self.latitude <= INDIA_LAT_MAX
            and INDIA_LON_MIN <= self.longitude <= INDIA_LON_MAX
        ):
            raise ValueError(
                f"Station {self.name!r} coordinates ({self.latitude}, {self.longitude}) "
                f"must fall inside India bounds lat [{INDIA_LAT_MIN}, {INDIA_LAT_MAX}], "
                f"lon [{INDIA_LON_MIN}, {INDIA_LON_MAX}]"
            )

        if self.static_provenance_status in {"verified", "estimated"}:
            missing_meta = [
                field_name
                for field_name in ("source_url", "source_type", "last_verified_at")
                if getattr(self, field_name) is None
            ]
            if missing_meta:
                raise ValueError(
                    f"Station {self.name!r} with static_provenance_status="
                    f"{self.static_provenance_status!r} is missing {missing_meta}"
                )

        return self

    def natural_key(self) -> tuple[str, str | None, str | None]:
        """Return the composite natural identifier tuple for idempotent station upserts."""
        return (self.name, self.city, self.state)


class SeedStationCatalog(BaseModel):
    """Top-level curated India charging station catalog container."""

    model_config = ConfigDict(extra="forbid")

    version: str = Field(min_length=1)
    verified_at: datetime
    stations: list[SeedStationEntry] = Field(min_length=1)

    @field_validator("verified_at")
    @classmethod
    def _normalize_verified_at(cls, value: datetime) -> datetime:
        normalized = _to_utc_datetime(value)
        assert normalized is not None
        return normalized

    @model_validator(mode="after")
    def _validate_unique_station_keys(self) -> "SeedStationCatalog":
        seen_keys: set[tuple[str, str | None, str | None]] = set()
        for station in self.stations:
            key = station.natural_key()
            if key in seen_keys:
                raise ValueError(f"Duplicate station natural key in seed catalog: {key}")
            seen_keys.add(key)
        return self


@dataclass(frozen=True)
class StationSeedSummary:
    """Summary counts returned by seed_india_stations."""

    created_stations: int
    updated_stations: int
    total_stations: int
    connectors_synced: int
    total_connectors: int


def load_and_validate_station_seed(seed_path: Path | None = None) -> SeedStationCatalog:
    """Read and strictly validate the India charging station seed JSON file."""
    target_path = seed_path or DEFAULT_STATION_SEED_PATH
    raw_text = target_path.read_text(encoding="utf-8")
    payload = json.loads(raw_text)
    return SeedStationCatalog.model_validate(payload)


def find_station_by_natural_key(
    db: Session,
    *,
    name: str,
    city: str | None,
    state: str | None,
) -> ChargingStation | None:
    """Find an existing ChargingStation matching the nullable-aware (name, city, state) key."""
    stmt = select(ChargingStation).where(
        ChargingStation.name == name,
        ChargingStation.city.is_(None) if city is None else ChargingStation.city == city,
        ChargingStation.state.is_(None) if state is None else ChargingStation.state == state,
    )
    return db.scalars(stmt).one_or_none()


def sync_station_connectors(
    db: Session,
    station: ChargingStation,
    connector_specs: list[tuple[str, float | None, int | None, str]],
) -> int:
    """Idempotently synchronize child ChargingConnector rows for a ChargingStation."""
    existing_rows = db.scalars(
        select(ChargingConnector)
        .where(ChargingConnector.station_id == station.id)
        .order_by(ChargingConnector.id)
    ).all()

    existing_occ_counts: dict[str, int] = defaultdict(int)
    existing_by_key: dict[tuple[str, int], ChargingConnector] = {}
    for row in existing_rows:
        occ_idx = existing_occ_counts[row.connector_type]
        existing_occ_counts[row.connector_type] += 1
        existing_by_key[(row.connector_type, occ_idx)] = row

    desired_occ_counts: dict[str, int] = defaultdict(int)
    seen_keys: set[tuple[str, int]] = set()
    synced_count = 0

    for connector_type, power_kw, count, provenance_status in connector_specs:
        occ_idx = desired_occ_counts[connector_type]
        desired_occ_counts[connector_type] += 1
        key = (connector_type, occ_idx)
        seen_keys.add(key)

        row = existing_by_key.get(key)
        if row is None:
            row = ChargingConnector(
                station_id=station.id,
                connector_type=connector_type,
                power_kw=power_kw,
                count=count,
                provenance_status=provenance_status,
            )
            db.add(row)
        else:
            row.power_kw = power_kw
            row.count = count
            row.provenance_status = provenance_status
        synced_count += 1

    for key, stale_row in existing_by_key.items():
        if key not in seen_keys:
            db.delete(stale_row)

    db.flush()
    return synced_count


def seed_india_stations(
    db: Session,
    seed_path: Path | None = None,
) -> StationSeedSummary:
    """Validate and idempotently upsert India charging stations and connector rows."""
    catalog = load_and_validate_station_seed(seed_path)

    created_stations = 0
    updated_stations = 0
    connectors_synced = 0

    for entry in catalog.stations:
        station = find_station_by_natural_key(
            db,
            name=entry.name,
            city=entry.city,
            state=entry.state,
        )

        # Static seed must never mark live occupancy as verified.
        normalized_verified_at = _to_utc_datetime(entry.last_verified_at)
        if station is None:
            station = ChargingStation(
                name=entry.name,
                operator=entry.operator,
                city=entry.city,
                state=entry.state,
                country=entry.country,
                latitude=entry.latitude,
                longitude=entry.longitude,
                address=entry.address,
                access_type=entry.access_type,
                static_provenance_status=entry.static_provenance_status,
                source_url=entry.source_url,
                source_type=entry.source_type,
                last_verified_at=normalized_verified_at,
                availability_status=entry.availability_status,
                is_live_verified=False,
                last_live_check_at=None,
            )
            db.add(station)
            db.flush()
            created_stations += 1
        else:
            station.operator = entry.operator
            station.country = entry.country
            station.latitude = entry.latitude
            station.longitude = entry.longitude
            station.address = entry.address
            station.access_type = entry.access_type
            station.static_provenance_status = entry.static_provenance_status
            station.source_url = entry.source_url
            station.source_type = entry.source_type
            station.last_verified_at = normalized_verified_at
            station.availability_status = entry.availability_status
            station.is_live_verified = False
            station.last_live_check_at = None
            updated_stations += 1

        connector_specs = [
            (
                conn.connector_type,
                conn.power_kw,
                conn.count,
                conn.provenance_status,
            )
            for conn in entry.connectors
        ]
        connectors_synced += sync_station_connectors(db, station, connector_specs)

    db.commit()
    total_stations = db.scalar(select(func.count()).select_from(ChargingStation)) or 0
    total_connectors = db.scalar(select(func.count()).select_from(ChargingConnector)) or 0
    return StationSeedSummary(
        created_stations=created_stations,
        updated_stations=updated_stations,
        total_stations=total_stations,
        connectors_synced=connectors_synced,
        total_connectors=total_connectors,
    )


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint to seed the configured database with India charging stations."""
    parser = argparse.ArgumentParser(
        description="Validate and idempotently seed VoltPath India EV charging stations."
    )
    parser.add_argument(
        "--seed-file",
        type=Path,
        default=None,
        help=(
            "Optional path to a station seed JSON file "
            "(defaults to backend/data/india_stations_seed.json)."
        ),
    )
    args = parser.parse_args(argv)

    with SessionLocal() as db:
        summary = seed_india_stations(db, seed_path=args.seed_file)

    print(
        f"STATION_SEED_SUMMARY created={summary.created_stations} "
        f"updated={summary.updated_stations} "
        f"total_stations={summary.total_stations} "
        f"connectors_synced={summary.connectors_synced} "
        f"total_connectors={summary.total_connectors}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
