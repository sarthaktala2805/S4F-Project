"""Offline integration tests for India charging station seed validation, idempotency, and OCM sync."""

from __future__ import annotations

from copy import deepcopy
import json
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.session import create_engine_for_url
from app.models.station import ChargingConnector, ChargingStation
from app.seeds import (
    DEFAULT_STATION_SEED_PATH,
    OCM_ATTRIBUTION,
    OCMConfigError,
    OCMSyncSummary,
    StationSeedSummary,
    load_and_validate_station_seed,
    seed_india_stations,
    sync_ocm_india_stations,
)
from app.seeds.ocm_sync import OCMUpstreamError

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
    db_url = f"sqlite:///{(tmp_path / 'test_station_seed.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            yield session
    finally:
        engine.dispose()


def _load_raw_station_seed() -> dict[str, Any]:
    return json.loads(DEFAULT_STATION_SEED_PATH.read_text(encoding="utf-8"))


def test_curated_india_station_seed_covers_metros_corridors_and_connectors() -> None:
    """Default India station seed validates, avoids forbidden branding, and covers metros & highways."""
    catalog = load_and_validate_station_seed()

    assert len(catalog.stations) >= 25
    raw_text = DEFAULT_STATION_SEED_PATH.read_text(encoding="utf-8")
    assert "VoltPath AI" not in raw_text

    cities = {station.city for station in catalog.stations if station.city}
    expected_metros = {
        "New Delhi",
        "Gurugram",
        "Noida",
        "Mumbai",
        "Navi Mumbai",
        "Bengaluru",
        "Chennai",
        "Hyderabad",
        "Pune",
        "Kolkata",
        "Ahmedabad",
    }
    assert expected_metros <= cities

    expected_corridor_stops = {
        "Khalapur",
        "Lonavala",
        "Ramanagara",
        "Mysuru",
        "Hosur",
        "Krishnagiri",
        "Vellore",
        "Sriperumbudur",
        "Neemrana",
        "Jaipur",
        "Kishangarh",
        "Udaipur",
        "Jewar",
        "Agra",
        "Kanpur",
        "Lucknow",
        "Anantapur",
        "Kurnool",
        "Vadodara",
        "Surat",
        "Vapi",
    }
    assert expected_corridor_stops <= cities

    connector_types = {
        conn.connector_type
        for station in catalog.stations
        for conn in station.connectors
    }
    assert {
        "CCS2",
        "Type 2",
        "LECCS",
        "15A-AC-Socket",
        "Bharat DC-001",
        "Bharat AC-001",
        "CHAdeMO",
    } <= connector_types

    # Strict static-vs-live separation across every curated entry
    availability_statuses = {station.availability_status for station in catalog.stations}
    assert availability_statuses <= {"unknown", "unavailable"}
    assert "unavailable" in availability_statuses
    for station in catalog.stations:
        assert station.is_live_verified is False
        assert station.last_live_check_at is None
        assert 6.0 <= station.latitude <= 38.5
        assert 68.0 <= station.longitude <= 98.0

    # Confirm undisclosed connector metadata uses null + unknown honestly
    unknown_connectors = [
        conn
        for station in catalog.stations
        for conn in station.connectors
        if conn.power_kw is None and conn.count is None
    ]
    assert unknown_connectors
    assert all(conn.provenance_status == "unknown" for conn in unknown_connectors)


@pytest.mark.parametrize(
    "case_name",
    [
        "is_live_verified_true",
        "availability_available",
        "availability_occupied",
        "availability_offline",
        "non_null_last_live_check_at",
        "outside_india_coordinates",
        "duplicate_natural_key",
        "null_connector_marked_verified",
    ],
)
def test_load_and_validate_station_seed_rejects_live_claims_and_bad_bounds(
    tmp_path: Path,
    case_name: str,
) -> None:
    """Validator rejects any fabricated live status, invalid coordinates, or duplicates."""
    payload = deepcopy(_load_raw_station_seed())
    first = payload["stations"][0]

    if case_name == "is_live_verified_true":
        first["is_live_verified"] = True
    elif case_name == "availability_available":
        first["availability_status"] = "available"
    elif case_name == "availability_occupied":
        first["availability_status"] = "occupied"
    elif case_name == "availability_offline":
        first["availability_status"] = "offline"
    elif case_name == "non_null_last_live_check_at":
        first["last_live_check_at"] = "2026-12-03T12:00:00Z"
    elif case_name == "outside_india_coordinates":
        first["latitude"] = 51.5074
        first["longitude"] = -0.1278
    elif case_name == "duplicate_natural_key":
        payload["stations"].append(deepcopy(first))
    elif case_name == "null_connector_marked_verified":
        first["connectors"][0]["power_kw"] = None
        first["connectors"][0]["count"] = None
        first["connectors"][0]["provenance_status"] = "verified"
    else:  # pragma: no cover - defensive guard
        raise AssertionError(f"Unhandled case {case_name}")

    bad_path = tmp_path / f"bad_station_seed_{case_name}.json"
    bad_path.write_text(json.dumps(payload), encoding="utf-8")

    with pytest.raises((ValidationError, ValueError)):
        load_and_validate_station_seed(bad_path)


def test_seed_india_stations_idempotent_on_isolated_sqlite(
    migrated_sqlite_session: Session,
    tmp_path: Path,
) -> None:
    """Seeding India stations is idempotent across re-runs and syncs connectors cleanly."""
    first = seed_india_stations(migrated_sqlite_session)
    assert isinstance(first, StationSeedSummary)
    assert first.created_stations >= 25
    assert first.updated_stations == 0
    assert first.total_stations == first.created_stations
    assert first.total_connectors == first.connectors_synced
    assert first.total_connectors > first.total_stations

    second = seed_india_stations(migrated_sqlite_session)
    assert second.created_stations == 0
    assert second.updated_stations == first.total_stations
    assert second.total_stations == first.total_stations
    assert second.total_connectors == first.total_connectors

    db_station_count = migrated_sqlite_session.scalar(
        select(func.count()).select_from(ChargingStation)
    )
    db_connector_count = migrated_sqlite_session.scalar(
        select(func.count()).select_from(ChargingConnector)
    )
    assert db_station_count == first.total_stations
    assert db_connector_count == first.total_connectors

    persisted_stations = migrated_sqlite_session.scalars(select(ChargingStation)).all()
    for station in persisted_stations:
        assert station.is_live_verified is False
        assert station.availability_status in {"unknown", "unavailable"}
        assert station.last_live_check_at is None
        assert len(station.connectors) >= 1

    # Verify updating a seed removes obsolete connectors cleanly without leaving orphans
    modified_payload = deepcopy(_load_raw_station_seed())
    modified_payload["stations"][0]["connectors"] = [modified_payload["stations"][0]["connectors"][0]]
    removed_connectors_delta = len(_load_raw_station_seed()["stations"][0]["connectors"]) - 1
    custom_path = tmp_path / "trimmed_connector_seed.json"
    custom_path.write_text(json.dumps(modified_payload), encoding="utf-8")

    third = seed_india_stations(migrated_sqlite_session, seed_path=custom_path)
    assert third.created_stations == 0
    assert third.total_stations == first.total_stations
    assert third.total_connectors == first.total_connectors - removed_connectors_delta


def test_sync_ocm_india_stations_mock_transport_headers_attribution_and_honesty(
    migrated_sqlite_session: Session,
) -> None:
    """Optional OCM sync sends X-API-Key/User-Agent, attributes CC BY 4.0, and never fakes live status."""
    captured_requests: list[httpx.Request] = []
    mock_pois = [
        {
            "ID": 900101,
            "DateLastVerified": "2026-11-28T10:30:00Z",
            "StatusType": {
                "ID": 50,
                "IsOperational": True,
                "Title": "Operational",
            },
            "UsageType": {
                "ID": 1,
                "Title": "Public",
            },
            "OperatorInfo": {
                "Title": "BESCOM Public EV",
            },
            "AddressInfo": {
                "Title": "MG Road Metro EV Hub",
                "AddressLine1": "MG Road Metro Station Parking",
                "Town": "Bengaluru",
                "StateOrProvince": "Karnataka",
                "Latitude": 12.9756,
                "Longitude": 77.6066,
            },
            "Connections": [
                {
                    "ConnectionType": {"Title": "CCS2"},
                    "PowerKW": 50.0,
                    "Quantity": 2,
                },
                {
                    "ConnectionType": {"Title": "Type 2"},
                    "PowerKW": None,
                    "Quantity": None,
                },
            ],
        },
        {
            # Malformed POI missing coordinates should be safely skipped
            "ID": 900102,
            "AddressInfo": {
                "Title": "Incomplete POI Without Coords",
                "Town": "Pune",
            },
        },
    ]

    def _handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(request)
        return httpx.Response(200, json=mock_pois)

    transport = httpx.MockTransport(_handler)
    custom_settings = Settings(
        OCM_BASE_URL="https://api.openchargemap.io/v3",
        OCM_API_KEY="test-ocm-api-key",
        HTTP_USER_AGENT="VoltPath-Test/1.0 (+https://voltpath.local)",
    )

    first_sync = sync_ocm_india_stations(
        migrated_sqlite_session,
        max_results=50,
        transport=transport,
        settings=custom_settings,
    )
    assert isinstance(first_sync, OCMSyncSummary)
    assert first_sync.attribution == OCM_ATTRIBUTION
    assert first_sync.attribution == "Open Charge Map (CC BY 4.0)"
    assert first_sync.fetched_pois == 2
    assert first_sync.created_stations == 1
    assert first_sync.updated_stations == 0
    assert first_sync.skipped_pois == 1
    assert first_sync.connectors_synced == 2
    assert first_sync.total_stations == 1

    assert len(captured_requests) == 1
    req = captured_requests[0]
    assert req.url.path == "/v3/poi/"
    assert req.url.params["countrycode"] == "IN"
    assert req.url.params["maxresults"] == "50"
    assert req.url.params["compact"] == "false"
    assert req.url.params["verbose"] == "false"
    assert req.headers["x-api-key"] == "test-ocm-api-key"
    assert req.headers["user-agent"] == "VoltPath-Test/1.0 (+https://voltpath.local)"

    station = migrated_sqlite_session.scalar(
        select(ChargingStation).where(ChargingStation.name == "MG Road Metro EV Hub")
    )
    assert station is not None
    assert station.source_type == "open_charge_map"
    assert station.source_url == "https://openchargemap.org/site/poi/details/900101"
    assert station.static_provenance_status == "estimated"
    assert station.operator == "BESCOM Public EV"
    assert station.access_type == "public"
    assert station.address == "MG Road Metro Station Parking"
    # Even though OCM StatusType claimed Operational, VoltPath must NOT mark live availability verified
    assert station.is_live_verified is False
    assert station.availability_status == "unknown"
    assert station.last_live_check_at is None
    assert len(station.connectors) == 2

    ccs2 = next(c for c in station.connectors if c.connector_type == "CCS2")
    assert ccs2.power_kw == 50.0
    assert ccs2.count == 2
    assert ccs2.provenance_status == "estimated"

    type2 = next(c for c in station.connectors if c.connector_type == "Type 2")
    assert type2.power_kw is None
    assert type2.count is None
    assert type2.provenance_status == "unknown"

    # Re-running OCM sync updates in place without duplicating stations or connectors
    second_sync = sync_ocm_india_stations(
        migrated_sqlite_session,
        max_results=50,
        transport=transport,
        settings=custom_settings,
    )
    assert second_sync.created_stations == 0
    assert second_sync.updated_stations == 1
    assert second_sync.total_stations == 1
    assert (
        migrated_sqlite_session.scalar(select(func.count()).select_from(ChargingConnector)) == 2
    )


def test_sync_ocm_india_stations_missing_api_key_raises_config_error(
    migrated_sqlite_session: Session,
) -> None:
    """Missing OCM_API_KEY raises OCMConfigError while static seeding continues to work without it."""
    settings_without_key = Settings(OCM_API_KEY=None)

    # Static seed succeeds with OCM_API_KEY unset (it remains strictly optional)
    static_summary = seed_india_stations(migrated_sqlite_session)
    assert static_summary.created_stations >= 25

    with pytest.raises(OCMConfigError):
        sync_ocm_india_stations(
            migrated_sqlite_session,
            settings=settings_without_key,
        )


def test_sync_ocm_india_stations_upstream_http_error_raises_ocm_upstream_error(
    migrated_sqlite_session: Session,
) -> None:
    """Upstream OCM HTTP failures surface cleanly as OCMUpstreamError."""

    def _error_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"error": "rate limited"})

    transport = httpx.MockTransport(_error_handler)
    settings = Settings(OCM_API_KEY="test-key")

    with pytest.raises(OCMUpstreamError):
        sync_ocm_india_stations(
            migrated_sqlite_session,
            transport=transport,
            settings=settings,
        )
