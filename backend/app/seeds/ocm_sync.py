"""Optional OpenChargeMap (CC BY 4.0) static charging station sync helper for India."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import math
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import SessionLocal
from app.models.station import ChargingStation
from app.seeds.station_seed_loader import (
    find_station_by_natural_key,
    sync_station_connectors,
)

OCM_ATTRIBUTION = "Open Charge Map (CC BY 4.0)"
MAX_OCM_RESULTS = 250


class OCMError(Exception):
    """Base error for OpenChargeMap API and sync operations."""


class OCMConfigError(OCMError):
    """Raised when OCM_API_KEY is missing or blank when calling OpenChargeMap sync."""


class OCMUpstreamError(OCMError):
    """Raised when OpenChargeMap returns an HTTP error or unexpected payload shape."""


@dataclass(frozen=True)
class OCMSyncSummary:
    """Summary returned after syncing OpenChargeMap POIs into static station records."""

    fetched_pois: int
    created_stations: int
    updated_stations: int
    skipped_pois: int
    connectors_synced: int
    total_stations: int
    attribution: str = OCM_ATTRIBUTION


def _clean_optional_text(value: Any, *, max_length: int | None = None) -> str | None:
    """Normalize arbitrary scalar text values, returning None for blanks."""
    if value is None:
        return None
    cleaned = str(value).strip()
    if not cleaned:
        return None
    if max_length is not None and len(cleaned) > max_length:
        return cleaned[:max_length]
    return cleaned


def _parse_positive_float(value: Any) -> float | None:
    """Parse a finite positive float or return None when absent/invalid."""
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed) or parsed <= 0:
        return None
    return parsed


def _parse_coordinate(value: Any, *, min_val: float, max_val: float) -> float | None:
    """Parse a finite latitude/longitude coordinate within inclusive bounds."""
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(parsed) or not (min_val <= parsed <= max_val):
        return None
    return parsed


def _parse_positive_int(value: Any) -> int | None:
    """Parse a positive integer count or return None when absent/invalid."""
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return None
    if parsed <= 0:
        return None
    return parsed


def _parse_ocm_datetime(value: Any) -> datetime | None:
    """Parse an ISO-8601 timestamp string from OpenChargeMap into UTC."""
    text = _clean_optional_text(value)
    if text is None:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _normalize_usage_type(raw_usage: Any) -> str | None:
    """Normalize OCM UsageType.Title into compact access_type metadata."""
    cleaned = _clean_optional_text(raw_usage, max_length=64)
    if cleaned is None:
        return None
    lower = cleaned.lower()
    if "public" in lower and "membership" not in lower and "restricted" not in lower:
        return "public"
    if "private" in lower or "restricted" in lower or "membership" in lower:
        return "semi_public"
    return lower.replace(" ", "_")[:64]


def fetch_ocm_india_stations(
    api_key: str,
    *,
    max_results: int = 100,
    base_url: str | None = None,
    user_agent: str | None = None,
    timeout_seconds: float | None = None,
    transport: httpx.BaseTransport | None = None,
) -> list[dict[str, Any]]:
    """Fetch Indian EV charging POIs from the OpenChargeMap v3 API."""
    cleaned_key = (api_key or "").strip()
    if not cleaned_key:
        raise OCMConfigError(
            "OCM_API_KEY is missing. Configure OCM_API_KEY before calling OpenChargeMap sync."
        )

    active_settings = get_settings()
    resolved_base_url = (base_url or active_settings.OCM_BASE_URL).rstrip("/")
    resolved_user_agent = (user_agent or active_settings.HTTP_USER_AGENT).strip()
    resolved_timeout = (
        timeout_seconds if timeout_seconds is not None else active_settings.HTTP_TIMEOUT_SECONDS
    )
    bounded_max = max(1, min(int(max_results), MAX_OCM_RESULTS))

    url = f"{resolved_base_url}/poi/"
    params = {
        "countrycode": "IN",
        "maxresults": bounded_max,
        "compact": "false",
        "verbose": "false",
    }
    headers = {
        "X-API-Key": cleaned_key,
        "User-Agent": resolved_user_agent,
        "Accept": "application/json",
    }

    try:
        with httpx.Client(timeout=resolved_timeout, transport=transport) as client:
            response = client.get(url, params=params, headers=headers)
            response.raise_for_status()
            payload = response.json()
    except httpx.HTTPStatusError as exc:
        raise OCMUpstreamError(
            f"OpenChargeMap API returned HTTP {exc.response.status_code}"
        ) from exc
    except httpx.HTTPError as exc:
        raise OCMUpstreamError(f"OpenChargeMap API request failed: {exc}") from exc
    except ValueError as exc:
        raise OCMUpstreamError("OpenChargeMap API returned invalid JSON") from exc

    if not isinstance(payload, list):
        raise OCMUpstreamError(
            f"Expected list payload from OpenChargeMap /poi/, got {type(payload).__name__}"
        )

    return [item for item in payload if isinstance(item, dict)]


def sync_ocm_india_stations(
    db: Session,
    *,
    api_key: str | None = None,
    max_results: int = 100,
    transport: httpx.BaseTransport | None = None,
    settings: Settings | None = None,
) -> OCMSyncSummary:
    """Sync OpenChargeMap India POIs as unverified static station metadata (CC BY 4.0)."""
    active_settings = settings or get_settings()
    resolved_key = (
        api_key if api_key is not None else (active_settings.OCM_API_KEY or "")
    ).strip()
    if not resolved_key:
        raise OCMConfigError(
            "OCM_API_KEY is optional for local seeding, but required to run sync_ocm_india_stations()."
        )

    pois = fetch_ocm_india_stations(
        resolved_key,
        max_results=max_results,
        base_url=active_settings.OCM_BASE_URL,
        user_agent=active_settings.HTTP_USER_AGENT,
        timeout_seconds=active_settings.HTTP_TIMEOUT_SECONDS,
        transport=transport,
    )

    created_stations = 0
    updated_stations = 0
    skipped_pois = 0
    connectors_synced = 0

    for poi in pois:
        address_info = poi.get("AddressInfo")
        if not isinstance(address_info, dict):
            skipped_pois += 1
            continue

        title = _clean_optional_text(address_info.get("Title"), max_length=255)
        latitude = _parse_coordinate(address_info.get("Latitude"), min_val=-90.0, max_val=90.0)
        longitude = _parse_coordinate(address_info.get("Longitude"), min_val=-180.0, max_val=180.0)
        if title is None or latitude is None or longitude is None:
            skipped_pois += 1
            continue

        city = _clean_optional_text(address_info.get("Town"), max_length=120)
        state = _clean_optional_text(address_info.get("StateOrProvince"), max_length=120)

        addr_parts = [
            part
            for part in (
                _clean_optional_text(address_info.get("AddressLine1")),
                _clean_optional_text(address_info.get("AddressLine2")),
            )
            if part is not None
        ]
        address = ", ".join(addr_parts) if addr_parts else None

        operator_info = poi.get("OperatorInfo")
        operator = (
            _clean_optional_text(operator_info.get("Title"), max_length=150)
            if isinstance(operator_info, dict)
            else None
        )

        usage_info = poi.get("UsageType")
        access_type = (
            _normalize_usage_type(usage_info.get("Title"))
            if isinstance(usage_info, dict)
            else None
        )

        poi_id = poi.get("ID")
        source_url = (
            f"https://openchargemap.org/site/poi/details/{poi_id}"
            if poi_id is not None
            else "https://openchargemap.org/"
        )
        last_verified_at = _parse_ocm_datetime(
            poi.get("DateLastVerified") or poi.get("DateLastStatusUpdate")
        )

        station = find_station_by_natural_key(
            db,
            name=title,
            city=city,
            state=state,
        )

        # Strictly separate static OCM metadata from live occupancy per REQ-14 / ADR-007.
        # Unverified OCM StatusType fields must never be treated as verified live availability.
        if station is None:
            station = ChargingStation(
                name=title,
                operator=operator,
                city=city,
                state=state,
                country="India",
                latitude=latitude,
                longitude=longitude,
                address=address,
                access_type=access_type,
                static_provenance_status="estimated",
                source_url=source_url,
                source_type="open_charge_map",
                last_verified_at=last_verified_at,
                availability_status="unknown",
                is_live_verified=False,
                last_live_check_at=None,
            )
            db.add(station)
            db.flush()
            created_stations += 1
        else:
            station.operator = operator
            station.country = "India"
            station.latitude = latitude
            station.longitude = longitude
            station.address = address
            station.access_type = access_type
            station.static_provenance_status = "estimated"
            station.source_url = source_url
            station.source_type = "open_charge_map"
            station.last_verified_at = last_verified_at
            station.availability_status = "unknown"
            station.is_live_verified = False
            station.last_live_check_at = None
            updated_stations += 1

        raw_connections = poi.get("Connections")
        connector_specs: list[tuple[str, float | None, int | None, str]] = []
        if isinstance(raw_connections, list):
            for conn in raw_connections:
                if not isinstance(conn, dict):
                    continue
                conn_type_info = conn.get("ConnectionType")
                connector_type = (
                    _clean_optional_text(conn_type_info.get("Title"), max_length=64)
                    if isinstance(conn_type_info, dict)
                    else None
                )
                if connector_type is None:
                    continue
                power_kw = _parse_positive_float(conn.get("PowerKW"))
                count = _parse_positive_int(conn.get("Quantity"))
                provenance_status = (
                    "estimated" if (power_kw is not None or count is not None) else "unknown"
                )
                connector_specs.append((connector_type, power_kw, count, provenance_status))

        connectors_synced += sync_station_connectors(db, station, connector_specs)

    db.commit()
    total_stations = db.scalar(select(func.count()).select_from(ChargingStation)) or 0
    return OCMSyncSummary(
        fetched_pois=len(pois),
        created_stations=created_stations,
        updated_stations=updated_stations,
        skipped_pois=skipped_pois,
        connectors_synced=connectors_synced,
        total_stations=total_stations,
        attribution=OCM_ATTRIBUTION,
    )


def main(argv: list[str] | None = None) -> int:
    """Optional CLI entrypoint to sync OpenChargeMap India POIs when OCM_API_KEY is set."""
    parser = argparse.ArgumentParser(
        description="Sync OpenChargeMap (CC BY 4.0) India stations as static baseline metadata."
    )
    parser.add_argument(
        "--max-results",
        type=int,
        default=100,
        help="Maximum POIs to request from OpenChargeMap (capped at 250).",
    )
    args = parser.parse_args(argv)

    with SessionLocal() as db:
        summary = sync_ocm_india_stations(db, max_results=args.max_results)

    print(
        f"OCM_SYNC_SUMMARY fetched={summary.fetched_pois} "
        f"created={summary.created_stations} "
        f"updated={summary.updated_stations} "
        f"skipped={summary.skipped_pois} "
        f"connectors={summary.connectors_synced} "
        f"total_stations={summary.total_stations} "
        f"attribution={summary.attribution!r}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
