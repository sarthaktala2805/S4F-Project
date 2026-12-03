"""Portable spatial charging station finder, EV compatibility matcher, and stop recommender."""

from __future__ import annotations

import math
from typing import Any

import sqlalchemy as sa
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.station import ChargingConnector, ChargingStation
from app.models.vehicle import Vehicle
from app.schemas.station import (
    AlongRouteStationsRequest,
    AlongRouteStationsResponse,
    ChargingConnectorResponse,
    ChargingStationResponse,
    ChargingStopRecommendation,
    CompatibilityMatch,
    StationListResponse,
)
from app.seeds.ocm_sync import OCM_ATTRIBUTION
from app.services.routing_providers import EARTH_RADIUS_KM, haversine_km

STATIC_CATALOG_ATTRIBUTION = "VoltPath Curated India Static Station Catalog"
LIVE_DATA_POLICY_NOTICE = (
    "Static station metadata (location, operator, connector types, rated kW) is strictly "
    "separated from live charger availability. Seeded and Open Charge Map records carry "
    "is_live_verified=false and availability_status='unknown' or 'unavailable'; VoltPath "
    "never fabricates or simulates real-time charger occupancy."
)

TARGET_RECHARGE_SOC_PERCENT = 80.0
MIN_EMERGENCY_ARRIVAL_SOC_PERCENT = 0.5
FAST_DC_MIN_KW = 20.0

_CONNECTOR_ALIASES: dict[str, str] = {
    "ccs2": "ccs2",
    "ccs 2": "ccs2",
    "ccs-2": "ccs2",
    "ccs type 2": "ccs2",
    "ccs (type 2)": "ccs2",
    "iec 62196-3": "ccs2",
    "ccs1": "ccs1",
    "ccs 1": "ccs1",
    "ccs-1": "ccs1",
    "ccs type 1": "ccs1",
    "ccs (type 1)": "ccs1",
    "type 2": "type 2",
    "type-2": "type 2",
    "type2": "type 2",
    "type 2 ac": "type 2",
    "type 2 (mennekes)": "type 2",
    "mennekes": "type 2",
    "iec 62196-2": "type 2",
    "leccs": "leccs",
    "ather leccs": "leccs",
    "15a-ac-socket": "15a-ac-socket",
    "15a ac socket": "15a-ac-socket",
    "15a socket": "15a-ac-socket",
    "15a": "15a-ac-socket",
    "3-pin 15a": "15a-ac-socket",
    "bharat dc-001": "bharat dc-001",
    "bharat dc 001": "bharat dc-001",
    "bharat dc001": "bharat dc-001",
    "bharat ac-001": "bharat ac-001",
    "bharat ac 001": "bharat ac-001",
    "bharat ac001": "bharat ac-001",
    "chademo": "chademo",
    "nacs": "nacs",
    "tesla": "nacs",
}

_DC_CONNECTOR_NORMS: frozenset[str] = frozenset(
    {"ccs2", "ccs1", "chademo", "nacs", "bharat dc-001"}
)


class StationQueryValidationError(ValueError):
    """Raised when station search spatial or filter query parameters are invalid."""


class StationVehicleNotFoundError(LookupError):
    """Raised when a requested vehicle_id for station filtering does not exist."""


def _escape_like_pattern(value: str) -> str:
    """Escape LIKE wildcards for predictable cross-dialect SQLite/PostgreSQL filtering."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _extract_vehicle_connectors(raw_connectors: Any) -> list[str]:
    """Normalize Vehicle.supported_connectors JSON into a clean list of strings."""
    if raw_connectors is None:
        return []
    if isinstance(raw_connectors, list):
        return [str(item).strip() for item in raw_connectors if str(item).strip()]
    if isinstance(raw_connectors, dict):
        return [str(key).strip() for key in raw_connectors.keys() if str(key).strip()]
    return []


def normalize_connector_type(raw_connector: str) -> str:
    """Normalize connector type labels and common aliases into canonical lowercase keys."""
    collapsed = " ".join(raw_connector.strip().replace("_", " ").split()).lower()
    return _CONNECTOR_ALIASES.get(collapsed, collapsed)


def parse_bbox(bbox_raw: str) -> tuple[float, float, float, float]:
    """Parse and validate 'min_lon,min_lat,max_lon,max_lat' bounding box string."""
    parts = [segment.strip() for segment in bbox_raw.split(",")]
    if len(parts) != 4 or any(not part for part in parts):
        raise StationQueryValidationError(
            "Invalid 'bbox' format; expected 4 comma-separated numbers 'min_lon,min_lat,max_lon,max_lat'."
        )
    try:
        min_lon, min_lat, max_lon, max_lat = (float(part) for part in parts)
    except ValueError as exc:
        raise StationQueryValidationError(
            "Invalid 'bbox' coordinates; all four bounds must be numeric."
        ) from exc

    if not all(math.isfinite(val) for val in (min_lon, min_lat, max_lon, max_lat)):
        raise StationQueryValidationError("Invalid 'bbox'; coordinates must be finite numbers.")
    if not (-180.0 <= min_lon <= 180.0 and -180.0 <= max_lon <= 180.0):
        raise StationQueryValidationError("Invalid 'bbox'; longitudes must lie within [-180, 180].")
    if not (-90.0 <= min_lat <= 90.0 and -90.0 <= max_lat <= 90.0):
        raise StationQueryValidationError("Invalid 'bbox'; latitudes must lie within [-90, 90].")
    if min_lon >= max_lon or min_lat >= max_lat:
        raise StationQueryValidationError(
            "Invalid 'bbox'; require min_lon < max_lon and min_lat < max_lat."
        )
    return (min_lon, min_lat, max_lon, max_lat)


def polyline_cumulative_distances_km(coords: list[list[float]]) -> list[float]:
    """Return cumulative Haversine distances (km) along [lon, lat] polyline vertices."""
    if not coords:
        return []
    cumulative = [0.0]
    for idx in range(1, len(coords)):
        prev_lon, prev_lat = coords[idx - 1][0], coords[idx - 1][1]
        curr_lon, curr_lat = coords[idx][0], coords[idx][1]
        seg_km = haversine_km(prev_lat, prev_lon, curr_lat, curr_lon)
        cumulative.append(cumulative[-1] + seg_km)
    return cumulative


def point_to_polyline_distance_km(
    lat: float,
    lon: float,
    coords: list[list[float]],
) -> tuple[float, float]:
    """Compute (min_distance_km, route_progress_km) from (lat, lon) to a [lon, lat] polyline."""
    if not coords:
        raise ValueError("Polyline coordinates must not be empty.")
    if len(coords) == 1:
        return (haversine_km(lat, lon, coords[0][1], coords[0][0]), 0.0)

    cum_distances = polyline_cumulative_distances_km(coords)
    km_per_deg_lat = EARTH_RADIUS_KM * math.pi / 180.0
    km_per_deg_lon = km_per_deg_lat * max(0.05, math.cos(math.radians(lat)))

    best_dist_km = float("inf")
    best_progress_km = 0.0

    for idx in range(len(coords) - 1):
        lon1, lat1 = coords[idx][0], coords[idx][1]
        lon2, lat2 = coords[idx + 1][0], coords[idx + 1][1]

        ax = (lon1 - lon) * km_per_deg_lon
        ay = (lat1 - lat) * km_per_deg_lat
        bx = (lon2 - lon) * km_per_deg_lon
        by = (lat2 - lat) * km_per_deg_lat

        dx = bx - ax
        dy = by - ay
        seg_len_sq = dx * dx + dy * dy
        if seg_len_sq <= 1e-12:
            t = 0.0
            proj_lon, proj_lat = lon1, lat1
        else:
            t = max(0.0, min(1.0, (-(ax * dx + ay * dy)) / seg_len_sq))
            proj_lon = lon1 + t * (lon2 - lon1)
            proj_lat = lat1 + t * (lat2 - lat1)

        dist_km = haversine_km(lat, lon, proj_lat, proj_lon)
        seg_len_km = cum_distances[idx + 1] - cum_distances[idx]
        progress_km = cum_distances[idx] + t * seg_len_km

        if dist_km < best_dist_km:
            best_dist_km = dist_km
            best_progress_km = progress_km

    return (best_dist_km, best_progress_km)


def evaluate_station_compatibility(
    station: ChargingStation,
    vehicle: Vehicle,
) -> tuple[CompatibilityMatch | None, list[str]]:
    """Determine if a station has connectors compatible with the requested EV."""
    vehicle_connectors = _extract_vehicle_connectors(vehicle.supported_connectors)
    vehicle_norms = {normalize_connector_type(item) for item in vehicle_connectors}
    if not vehicle_norms:
        return (None, [])

    allows_type2_ac_fallback = (
        "ccs2" in vehicle_norms
        and vehicle.max_ac_kw is not None
        and vehicle.max_ac_kw > 0.0
    )

    exact_matches: list[str] = []
    ac_matches: list[str] = []
    seen_exact: set[str] = set()
    seen_ac: set[str] = set()

    for conn in station.connectors:
        norm = normalize_connector_type(conn.connector_type)
        if norm in vehicle_norms:
            if conn.connector_type not in seen_exact:
                seen_exact.add(conn.connector_type)
                exact_matches.append(conn.connector_type)
        elif allows_type2_ac_fallback and norm == "type 2":
            if conn.connector_type not in seen_ac:
                seen_ac.add(conn.connector_type)
                ac_matches.append(conn.connector_type)

    if exact_matches:
        combined = exact_matches + [label for label in ac_matches if label not in seen_exact]
        return ("exact", combined)
    if ac_matches:
        return ("ac_compatible", ac_matches)
    return (None, [])


def _build_live_status_disclosure(station: ChargingStation) -> str:
    """Return an explicit, non-empty disclosure separating static metadata from live availability."""
    if not station.is_live_verified:
        if station.availability_status == "unavailable":
            return (
                "Live charger occupancy/availability is unavailable (is_live_verified=false); "
                "static station metadata only — confirm operational status with the operator before arrival."
            )
        return (
            "Live charger occupancy/availability is unknown/unverified (is_live_verified=false); "
            "static station metadata only — real-time port status is not simulated."
        )
    return "Live charger status verified by operator telemetry feed."


def _to_station_response(
    station: ChargingStation,
    *,
    distance_km: float | None = None,
    route_progress_km: float | None = None,
    compatibility_match: CompatibilityMatch | None = None,
    compatible_connectors: list[str] | None = None,
) -> ChargingStationResponse:
    """Serialize a ChargingStation ORM row with strict static-vs-live disclosure."""
    sorted_connectors = sorted(
        station.connectors,
        key=lambda c: (
            -(c.power_kw if c.power_kw is not None else -1.0),
            c.connector_type.lower(),
            c.id,
        ),
    )
    return ChargingStationResponse(
        id=station.id,
        name=station.name,
        operator=station.operator,
        city=station.city,
        state=station.state,
        country=station.country,
        latitude=station.latitude,
        longitude=station.longitude,
        address=station.address,
        access_type=station.access_type,
        static_provenance_status=station.static_provenance_status,  # type: ignore[arg-type]
        source_url=station.source_url,
        source_type=station.source_type,
        last_verified_at=station.last_verified_at,
        connectors=[
            ChargingConnectorResponse.model_validate(conn) for conn in sorted_connectors
        ],
        availability_status=station.availability_status,  # type: ignore[arg-type]
        is_live_verified=bool(station.is_live_verified),
        last_live_check_at=station.last_live_check_at,
        live_status_disclosure=_build_live_status_disclosure(station),
        distance_km=round(distance_km, 3) if distance_km is not None else None,
        route_progress_km=round(route_progress_km, 3) if route_progress_km is not None else None,
        compatibility_match=compatibility_match,
        compatible_connectors=list(compatible_connectors or []),
    )


def _collect_attributions(
    stations: list[ChargingStation],
    *,
    db_has_ocm: bool = False,
) -> list[str]:
    """Build required source attributions, including Open Charge Map (CC BY 4.0) when applicable."""
    attributions: list[str] = []
    has_non_ocm = any(station.source_type != "open_charge_map" for station in stations)
    has_ocm = db_has_ocm or any(station.source_type == "open_charge_map" for station in stations)

    if has_non_ocm or not has_ocm:
        attributions.append(STATIC_CATALOG_ATTRIBUTION)
    if has_ocm:
        attributions.append(OCM_ATTRIBUTION)
    return attributions


def _matching_connectors_for_power_check(
    station: ChargingStation,
    *,
    requested_connector_norms: set[str],
    compatible_connectors: list[str],
) -> list[ChargingConnector]:
    """Return connectors relevant for min_power_kw evaluation."""
    if requested_connector_norms:
        return [
            conn
            for conn in station.connectors
            if normalize_connector_type(conn.connector_type) in requested_connector_norms
        ]
    if compatible_connectors:
        compat_set = set(compatible_connectors)
        return [conn for conn in station.connectors if conn.connector_type in compat_set]
    return list(station.connectors)


def search_stations(
    db: Session,
    *,
    q: str | None = None,
    city: str | None = None,
    state: str | None = None,
    lat: float | None = None,
    lon: float | None = None,
    radius_km: float = 25.0,
    bbox: str | None = None,
    connector: str | None = None,
    vehicle_id: int | None = None,
    access_type: str | None = None,
    min_power_kw: float | None = None,
    limit: int = 50,
    offset: int = 0,
) -> StationListResponse:
    """Query charging stations with portable spatial filters, connector compatibility, and pagination."""
    if (lat is None) != (lon is None):
        raise StationQueryValidationError(
            "Both 'lat' and 'lon' must be provided together for proximity search."
        )
    if lat is not None and lon is not None:
        if not (math.isfinite(lat) and math.isfinite(lon)):
            raise StationQueryValidationError("'lat' and 'lon' must be finite numbers.")
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            raise StationQueryValidationError(
                "'lat' must be in [-90, 90] and 'lon' must be in [-180, 180]."
            )

    parsed_bbox = parse_bbox(bbox) if bbox is not None and bbox.strip() else None
    if bbox is not None and not bbox.strip():
        raise StationQueryValidationError("'bbox' cannot be blank when provided.")

    vehicle: Vehicle | None = None
    if vehicle_id is not None:
        vehicle = db.scalar(select(Vehicle).where(Vehicle.id == vehicle_id))
        if vehicle is None:
            raise StationVehicleNotFoundError(f"Vehicle with id={vehicle_id} was not found.")

    stmt = select(ChargingStation).options(selectinload(ChargingStation.connectors))

    trimmed_q = q.strip() if q else ""
    if trimmed_q:
        like_pattern = _escape_like_pattern(trimmed_q)
        stmt = stmt.where(
            or_(
                ChargingStation.name.ilike(like_pattern, escape="\\"),
                ChargingStation.operator.ilike(like_pattern, escape="\\"),
                ChargingStation.city.ilike(like_pattern, escape="\\"),
                ChargingStation.state.ilike(like_pattern, escape="\\"),
                ChargingStation.address.ilike(like_pattern, escape="\\"),
            )
        )

    trimmed_city = city.strip() if city else ""
    if trimmed_city:
        city_pattern = _escape_like_pattern(trimmed_city)
        stmt = stmt.where(
            ChargingStation.city.is_not(None),
            ChargingStation.city.ilike(city_pattern, escape="\\"),
        )

    trimmed_state = state.strip() if state else ""
    if trimmed_state:
        state_pattern = _escape_like_pattern(trimmed_state)
        stmt = stmt.where(
            ChargingStation.state.is_not(None),
            ChargingStation.state.ilike(state_pattern, escape="\\"),
        )

    trimmed_access = access_type.strip() if access_type else ""
    if trimmed_access:
        stmt = stmt.where(
            ChargingStation.access_type.is_not(None),
            sa.func.lower(ChargingStation.access_type) == trimmed_access.lower(),
        )

    if parsed_bbox is not None:
        min_lon, min_lat, max_lon, max_lat = parsed_bbox
        stmt = stmt.where(
            ChargingStation.longitude >= min_lon,
            ChargingStation.longitude <= max_lon,
            ChargingStation.latitude >= min_lat,
            ChargingStation.latitude <= max_lat,
        )

    if lat is not None and lon is not None:
        # Portable SQL bounding-box prefilter prior to exact Haversine evaluation in Python.
        lat_delta = radius_km / 110.574 + 0.02
        cos_lat = max(0.1, math.cos(math.radians(lat)))
        lon_delta = radius_km / (111.320 * cos_lat) + 0.02
        stmt = stmt.where(
            ChargingStation.latitude.between(lat - lat_delta, lat + lat_delta),
            ChargingStation.longitude.between(lon - lon_delta, lon + lon_delta),
        )

    candidate_stations = list(db.scalars(stmt).all())

    requested_connector_norms: set[str] = set()
    if connector and connector.strip():
        requested_connector_norms = {
            normalize_connector_type(token)
            for token in connector.split(",")
            if token.strip()
        }

    matched_entries: list[
        tuple[ChargingStation, float | None, CompatibilityMatch | None, list[str], float]
    ] = []

    for station in candidate_stations:
        dist_km: float | None = None
        if lat is not None and lon is not None:
            dist_km = haversine_km(lat, lon, station.latitude, station.longitude)
            if dist_km > radius_km:
                continue

        if requested_connector_norms:
            station_norms = {
                normalize_connector_type(conn.connector_type) for conn in station.connectors
            }
            if not (station_norms & requested_connector_norms):
                continue

        compat_match: CompatibilityMatch | None = None
        compat_connectors: list[str] = []
        if vehicle is not None:
            compat_match, compat_connectors = evaluate_station_compatibility(station, vehicle)
            if compat_match is None:
                continue

        power_candidates = _matching_connectors_for_power_check(
            station,
            requested_connector_norms=requested_connector_norms,
            compatible_connectors=compat_connectors,
        )
        known_powers = [conn.power_kw for conn in power_candidates if conn.power_kw is not None]
        max_power_kw = max(known_powers) if known_powers else 0.0
        if min_power_kw is not None and max_power_kw < min_power_kw:
            continue

        matched_entries.append((station, dist_km, compat_match, compat_connectors, max_power_kw))

    if lat is not None and lon is not None:
        matched_entries.sort(
            key=lambda entry: (
                entry[1] if entry[1] is not None else float("inf"),
                0 if entry[2] == "exact" else (1 if entry[2] == "ac_compatible" else 2),
                -entry[4],
                entry[0].name.lower(),
                entry[0].id,
            )
        )
    elif vehicle is not None:
        matched_entries.sort(
            key=lambda entry: (
                0 if entry[2] == "exact" else 1,
                -entry[4],
                (entry[0].city or "").lower(),
                entry[0].name.lower(),
                entry[0].id,
            )
        )
    else:
        matched_entries.sort(
            key=lambda entry: (
                (entry[0].city or "").lower(),
                entry[0].name.lower(),
                entry[0].id,
            )
        )

    total = len(matched_entries)
    paged_entries = matched_entries[offset : offset + limit]
    paged_stations = [entry[0] for entry in paged_entries]

    db_has_ocm = (
        db.scalar(
            select(ChargingStation.id)
            .where(ChargingStation.source_type == "open_charge_map")
            .limit(1)
        )
        is not None
    )

    items = [
        _to_station_response(
            station,
            distance_km=dist_km,
            compatibility_match=compat_match,
            compatible_connectors=compat_connectors,
        )
        for station, dist_km, compat_match, compat_connectors, _ in paged_entries
    ]

    return StationListResponse(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
        live_data_policy_notice=LIVE_DATA_POLICY_NOTICE,
        attributions=_collect_attributions(paged_stations, db_has_ocm=db_has_ocm),
    )


def _select_best_charge_power(
    station: ChargingStation,
    vehicle: Vehicle | None,
    compatible_connectors: list[str],
    compatibility_match: CompatibilityMatch | None,
) -> tuple[float | None, float | None, float | None, bool, str | None]:
    """Resolve effective charging kW without fabricating missing vehicle or station power ratings."""
    if compatible_connectors:
        if compatibility_match == "exact" and vehicle is not None:
            vehicle_norms = {
                normalize_connector_type(item)
                for item in _extract_vehicle_connectors(vehicle.supported_connectors)
            }
            candidate_conns = [
                c
                for c in station.connectors
                if normalize_connector_type(c.connector_type) in vehicle_norms
            ]
        else:
            compat_set = set(compatible_connectors)
            candidate_conns = [c for c in station.connectors if c.connector_type in compat_set]
    else:
        candidate_conns = list(station.connectors)

    has_fast_dc = False
    best_effective_kw: float | None = None
    best_station_kw: float | None = None
    best_vehicle_kw: float | None = None
    best_known_station_kw: float | None = None

    for conn in candidate_conns:
        norm = normalize_connector_type(conn.connector_type)
        is_dc = norm in _DC_CONNECTOR_NORMS
        if is_dc and (conn.power_kw is None or conn.power_kw >= FAST_DC_MIN_KW):
            has_fast_dc = True

        if conn.power_kw is not None:
            if best_known_station_kw is None or conn.power_kw > best_known_station_kw:
                best_known_station_kw = conn.power_kw

        if vehicle is None or conn.power_kw is None:
            continue

        veh_limit_kw = vehicle.max_dc_kw if is_dc else vehicle.max_ac_kw
        if veh_limit_kw is None or veh_limit_kw <= 0.0:
            continue

        effective_kw = min(conn.power_kw, veh_limit_kw)
        if best_effective_kw is None or effective_kw > best_effective_kw:
            best_effective_kw = effective_kw
            best_station_kw = conn.power_kw
            best_vehicle_kw = veh_limit_kw

    if best_effective_kw is not None:
        return (best_effective_kw, best_station_kw, best_vehicle_kw, has_fast_dc, None)

    if vehicle is None:
        disclosure = (
            "Charge duration unavailable because vehicle_id was not supplied."
        )
    elif best_known_station_kw is None:
        disclosure = (
            "Charge duration unavailable because station connector power_kw is unknown/undisclosed."
        )
    else:
        disclosure = (
            "Charge duration unavailable because the vehicle's max DC/AC charging rate is "
            f"unknown/undisclosed (station compatible connector rated up to {best_known_station_kw:.1f} kW)."
        )

    return (None, best_known_station_kw, None, has_fast_dc, disclosure)


def find_stations_and_stops_along_route(
    db: Session,
    payload: AlongRouteStationsRequest,
    *,
    vehicle: Vehicle | None = None,
) -> AlongRouteStationsResponse:
    """Find compatible stations within a route corridor and recommend stops for low SoC."""
    resolved_vehicle = vehicle
    if payload.vehicle_id is not None and resolved_vehicle is None:
        resolved_vehicle = db.scalar(select(Vehicle).where(Vehicle.id == payload.vehicle_id))
        if resolved_vehicle is None:
            raise StationVehicleNotFoundError(
                f"Vehicle with id={payload.vehicle_id} was not found."
            )

    coords = payload.geometry.coordinates
    cum_distances = polyline_cumulative_distances_km(coords)
    total_route_km = cum_distances[-1] if cum_distances else 0.0

    lons = [pt[0] for pt in coords]
    lats = [pt[1] for pt in coords]
    min_lat, max_lat = min(lats), max(lats)
    min_lon, max_lon = min(lons), max(lons)
    mid_lat = 0.5 * (min_lat + max_lat)

    lat_delta = payload.corridor_radius_km / 110.574 + 0.05
    lon_delta = payload.corridor_radius_km / (111.320 * max(0.1, math.cos(math.radians(mid_lat)))) + 0.05

    stmt = (
        select(ChargingStation)
        .options(selectinload(ChargingStation.connectors))
        .where(
            ChargingStation.latitude.between(min_lat - lat_delta, max_lat + lat_delta),
            ChargingStation.longitude.between(min_lon - lon_delta, max_lon + lon_delta),
        )
    )
    candidate_stations = list(db.scalars(stmt).all())

    corridor_records: list[
        tuple[
            ChargingStation,
            ChargingStationResponse,
            float,
            float,
            CompatibilityMatch | None,
            list[str],
            float | None,
            bool,
        ]
    ] = []

    for station in candidate_stations:
        detour_km, progress_km = point_to_polyline_distance_km(
            station.latitude,
            station.longitude,
            coords,
        )
        if detour_km > payload.corridor_radius_km:
            continue

        compat_match: CompatibilityMatch | None = None
        compat_connectors: list[str] = []
        if resolved_vehicle is not None:
            compat_match, compat_connectors = evaluate_station_compatibility(
                station, resolved_vehicle
            )
            if compat_match is None:
                continue

        if compat_connectors:
            compat_set = set(compat_connectors)
            power_conns = [c for c in station.connectors if c.connector_type in compat_set]
        else:
            power_conns = list(station.connectors)

        known_powers = [c.power_kw for c in power_conns if c.power_kw is not None]
        max_compat_kw = max(known_powers) if known_powers else None
        has_fast_dc = any(
            normalize_connector_type(c.connector_type) in _DC_CONNECTOR_NORMS
            and (c.power_kw is None or c.power_kw >= FAST_DC_MIN_KW)
            for c in power_conns
        )

        station_resp = _to_station_response(
            station,
            distance_km=detour_km,
            route_progress_km=progress_km,
            compatibility_match=compat_match,
            compatible_connectors=compat_connectors,
        )
        corridor_records.append(
            (
                station,
                station_resp,
                progress_km,
                detour_km,
                compat_match,
                compat_connectors,
                max_compat_kw,
                has_fast_dc,
            )
        )

    corridor_records.sort(key=lambda item: (item[2], item[3], item[0].id))
    corridor_stations = [item[1] for item in corridor_records]
    corridor_orm_rows = [item[0] for item in corridor_records]

    warnings: list[str] = []
    recommendations: list[ChargingStopRecommendation] = []
    charging_stop_needed = False

    if payload.predicted_kwh is not None and payload.usable_battery_kwh is None:
        warnings.append(
            "Charging-stop SoC simulation skipped because usable_battery_kwh is unknown/unavailable."
        )
    elif (
        payload.predicted_kwh is not None
        and payload.usable_battery_kwh is not None
        and total_route_km > 0.0
    ):
        total_consumed_pct = (payload.predicted_kwh / payload.usable_battery_kwh) * 100.0
        projected_end_soc = payload.starting_soc_percent - total_consumed_pct

        if projected_end_soc <= payload.low_battery_threshold_percent:
            charging_stop_needed = True

            if not corridor_records:
                warnings.append(
                    f"Charging stop required (projected end SoC {max(0.0, projected_end_soc):.1f}% "
                    f"at or below {payload.low_battery_threshold_percent:.1f}% safety buffer), "
                    f"but zero compatible stations were found within {payload.corridor_radius_km:.1f} km "
                    "of the route corridor."
                )
            else:
                soc_pct_per_km = total_consumed_pct / total_route_km
                current_progress_km = 0.0
                current_soc = payload.starting_soc_percent
                selected_station_ids: set[int] = set()

                for _ in range(len(corridor_records)):
                    remaining_route_km = max(0.0, total_route_km - current_progress_km)
                    projected_finish_soc = current_soc - remaining_route_km * soc_pct_per_km
                    if projected_finish_soc > payload.low_battery_threshold_percent:
                        break

                    min_forward_progress = current_progress_km + (
                        0.25 if selected_station_ids else -1e-6
                    )

                    safe_candidates: list[tuple[Any, float]] = []
                    reserve_candidates: list[tuple[Any, float]] = []

                    for rec in corridor_records:
                        station_obj, _, prog_km, _, _, _, _, _ = rec
                        if station_obj.id in selected_station_ids:
                            continue
                        if prog_km < min_forward_progress:
                            continue

                        leg_km = max(0.0, prog_km - current_progress_km)
                        arrival_soc = current_soc - leg_km * soc_pct_per_km
                        if arrival_soc >= payload.low_battery_threshold_percent:
                            safe_candidates.append((rec, arrival_soc))
                        elif arrival_soc >= MIN_EMERGENCY_ARRIVAL_SOC_PERCENT:
                            reserve_candidates.append((rec, arrival_soc))

                    used_reserve_fallback = False
                    pool = safe_candidates
                    if not pool and reserve_candidates:
                        pool = reserve_candidates
                        used_reserve_fallback = True

                    if not pool:
                        deplete_km = (
                            current_progress_km + (current_soc / soc_pct_per_km)
                            if soc_pct_per_km > 0.0
                            else current_progress_km
                        )
                        warnings.append(
                            f"Range gap warning: projected battery depletes near "
                            f"{min(total_route_km, deplete_km):.1f} km before reaching another "
                            f"compatible charging station within {payload.corridor_radius_km:.1f} km corridor."
                        )
                        break

                    def _rank_candidate(candidate_tuple: tuple[Any, float]) -> tuple[int, float]:
                        rec, _ = candidate_tuple
                        _, _, prog_km, detour_km, compat_match, _, max_kw, has_fast_dc = rec
                        if compat_match == "exact" and has_fast_dc:
                            tier = 0
                        elif compat_match in {"exact", None}:
                            tier = 1
                        else:
                            tier = 2
                        score = prog_km - 2.0 * detour_km + 0.1 * (max_kw or 0.0)
                        return (tier, -score)

                    chosen_rec, arrival_soc = min(pool, key=_rank_candidate)
                    (
                        chosen_station,
                        chosen_resp,
                        chosen_progress_km,
                        chosen_detour_km,
                        chosen_compat,
                        chosen_conns,
                        _,
                        _,
                    ) = chosen_rec

                    selected_station_ids.add(chosen_station.id)
                    if used_reserve_fallback:
                        warnings.append(
                            f"Low reserve warning: projected arrival SoC at {chosen_station.name} "
                            f"({chosen_progress_km:.1f} km) is {arrival_soc:.1f}%, below the "
                            f"{payload.low_battery_threshold_percent:.1f}% safety threshold."
                        )

                    target_soc = TARGET_RECHARGE_SOC_PERCENT
                    charge_delta_soc = max(0.0, target_soc - arrival_soc)
                    charge_kwh = (charge_delta_soc / 100.0) * payload.usable_battery_kwh

                    (
                        effective_kw,
                        station_kw,
                        vehicle_kw,
                        _,
                        power_disclosure,
                    ) = _select_best_charge_power(
                        chosen_station,
                        resolved_vehicle,
                        chosen_conns,
                        chosen_compat,
                    )

                    if effective_kw is not None and effective_kw > 0.0:
                        est_minutes: float | None = round((charge_kwh / effective_kw) * 60.0, 1)
                        assert station_kw is not None and vehicle_kw is not None
                        charge_disclosure = (
                            f"Estimated from {charge_kwh:.2f} kWh at {effective_kw:.1f} kW "
                            f"(min of station {station_kw:.1f} kW and vehicle {vehicle_kw:.1f} kW; "
                            f"assumes linear charging to {target_soc:.0f}% SoC)."
                        )
                    else:
                        est_minutes = None
                        charge_disclosure = power_disclosure

                    conn_summary = ", ".join(chosen_conns) if chosen_conns else "available connectors"
                    compat_label = f" ({chosen_compat})" if chosen_compat else ""
                    reason = (
                        f"Projected route SoC drops to {arrival_soc:.1f}% by {chosen_progress_km:.1f} km "
                        f"(safety buffer {payload.low_battery_threshold_percent:.1f}%); "
                        f"recommends {chosen_station.name} supporting {conn_summary}{compat_label} "
                        f"({chosen_detour_km:.2f} km off corridor; live availability unverified)."
                    )

                    recommendations.append(
                        ChargingStopRecommendation(
                            station=chosen_resp,
                            route_progress_km=round(chosen_progress_km, 3),
                            detour_km=round(chosen_detour_km, 3),
                            projected_arrival_soc_percent=round(arrival_soc, 2),
                            recommended_charge_to_soc_percent=target_soc,
                            estimated_charge_time_min=est_minutes,
                            charge_time_disclosure=charge_disclosure,
                            recommendation_reason=reason,
                        )
                    )

                    current_progress_km = chosen_progress_km
                    current_soc = target_soc

    return AlongRouteStationsResponse(
        corridor_stations=corridor_stations,
        total_corridor_stations=len(corridor_stations),
        charging_stop_needed=charging_stop_needed,
        charging_stop_recommendations=recommendations,
        corridor_warnings=warnings,
        live_data_policy_notice=LIVE_DATA_POLICY_NOTICE,
        attributions=_collect_attributions(corridor_orm_rows),
    )
