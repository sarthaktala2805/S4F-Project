"""Global EV catalog endpoints: search/filter, comparison, and per-spec provenance."""

from collections.abc import Sequence
from typing import Any, Literal

import sqlalchemy as sa
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.db.session import get_db
from app.models.vehicle import VEHICLE_CATEGORIES, Vehicle, VehicleSpecProvenance
from app.schemas.vehicle import (
    COMPARISON_FIELDS,
    ProvenanceSummary,
    VehicleCategory,
    VehicleCompareResponse,
    VehicleDetailResponse,
    VehicleFacetsResponse,
    VehicleListResponse,
    VehicleSpecProvenanceResponse,
    VehicleSummaryResponse,
)
from app.seeds.ev_seed_loader import TRACKED_SPEC_FIELDS

router = APIRouter()

VehicleSortOption = Literal["make", "range_desc", "battery_desc", "year_desc"]

_SPEC_FIELD_ORDER: dict[str, int] = {
    field_name: idx for idx, field_name in enumerate(TRACKED_SPEC_FIELDS)
}


def _escape_like_pattern(value: str) -> str:
    """Escape LIKE wildcards so literal user terms match predictably across SQL dialects."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _extract_connectors(raw_connectors: Any) -> list[str] | None:
    """Normalize supported_connectors JSON into a list of strings while preserving None."""
    if raw_connectors is None:
        return None
    if isinstance(raw_connectors, list):
        return [str(item).strip() for item in raw_connectors if str(item).strip()]
    if isinstance(raw_connectors, dict):
        return [str(key).strip() for key in raw_connectors.keys() if str(key).strip()]
    return None


def _build_provenance_summary(
    records: Sequence[VehicleSpecProvenance],
) -> ProvenanceSummary:
    """Count provenance statuses across a vehicle's provenance records."""
    counts = {
        "verified": 0,
        "estimated": 0,
        "unknown": 0,
        "unavailable": 0,
    }
    for record in records:
        if record.provenance_status in counts:
            counts[record.provenance_status] += 1

    return ProvenanceSummary(
        verified_count=counts["verified"],
        estimated_count=counts["estimated"],
        unknown_count=counts["unknown"],
        unavailable_count=counts["unavailable"],
        total_fields=len(records),
    )


def _order_provenance_records(
    records: Sequence[VehicleSpecProvenance],
) -> list[VehicleSpecProvenance]:
    """Sort provenance records by canonical TRACKED_SPEC_FIELDS order, then alphabetically."""
    return sorted(
        records,
        key=lambda row: (
            _SPEC_FIELD_ORDER.get(row.field_name, len(_SPEC_FIELD_ORDER)),
            row.field_name,
        ),
    )


def _vehicle_base_payload(vehicle: Vehicle) -> dict[str, Any]:
    """Extract shared vehicle fields and provenance summary without coercing nulls."""
    return {
        "id": vehicle.id,
        "make": vehicle.make,
        "model": vehicle.model,
        "variant": vehicle.variant,
        "model_year": vehicle.model_year,
        "market_country": vehicle.market_country,
        "category": vehicle.category,
        "battery_capacity_kwh": vehicle.battery_capacity_kwh,
        "usable_battery_kwh": vehicle.usable_battery_kwh,
        "claimed_range_km": vehicle.claimed_range_km,
        "range_test_cycle": vehicle.range_test_cycle,
        "motor_power_kw": vehicle.motor_power_kw,
        "curb_weight_kg": vehicle.curb_weight_kg,
        "drag_coefficient": vehicle.drag_coefficient,
        "frontal_area_m2": vehicle.frontal_area_m2,
        "max_ac_kw": vehicle.max_ac_kw,
        "max_dc_kw": vehicle.max_dc_kw,
        "supported_connectors": _extract_connectors(vehicle.supported_connectors),
        "model_3d_category": vehicle.model_3d_category,
        "model_3d_asset_url": vehicle.model_3d_asset_url,
        "is_generic_3d_fallback": vehicle.is_generic_3d_fallback,
        "image_url": vehicle.image_url,
        "image_source_url": vehicle.image_source_url,
        "image_attribution": vehicle.image_attribution,
        "image_license": vehicle.image_license,
        "provenance_summary": _build_provenance_summary(vehicle.provenance_records),
    }


def _to_vehicle_summary(vehicle: Vehicle) -> VehicleSummaryResponse:
    """Serialize a Vehicle ORM row into a summary response."""
    return VehicleSummaryResponse.model_validate(_vehicle_base_payload(vehicle))


def _to_vehicle_detail(vehicle: Vehicle) -> VehicleDetailResponse:
    """Serialize a Vehicle ORM row into a full detail response with provenance citations."""
    payload = _vehicle_base_payload(vehicle)
    ordered_records = _order_provenance_records(vehicle.provenance_records)
    payload["created_at"] = vehicle.created_at
    payload["provenance_records"] = [
        VehicleSpecProvenanceResponse.model_validate(record)
        for record in ordered_records
    ]
    return VehicleDetailResponse.model_validate(payload)


def _compute_available_facets(db: Session) -> VehicleFacetsResponse:
    """Collect available catalog facet values across all stored vehicles."""
    rows = db.execute(
        select(
            Vehicle.category,
            Vehicle.market_country,
            Vehicle.supported_connectors,
        )
    ).all()

    present_categories = {row.category for row in rows if row.category in VEHICLE_CATEGORIES}
    categories: list[VehicleCategory] = [
        cat for cat in VEHICLE_CATEGORIES if cat in present_categories
    ]  # type: ignore[assignment]

    market_countries = sorted(
        {
            row.market_country.strip()
            for row in rows
            if row.market_country and row.market_country.strip()
        }
    )

    connector_set: set[str] = set()
    for row in rows:
        connectors = _extract_connectors(row.supported_connectors)
        if connectors:
            connector_set.update(connectors)

    return VehicleFacetsResponse(
        categories=categories,
        market_countries=market_countries,
        connectors=sorted(connector_set),
    )


def _parse_category_filters(category: list[str] | None) -> list[str]:
    """Parse repeated or comma-separated categories and reject unknown values with HTTP 422."""
    if not category:
        return []

    parsed: list[str] = []
    for raw_item in category:
        for token in raw_item.split(","):
            cleaned = token.strip().lower()
            if not cleaned:
                continue
            if cleaned not in VEHICLE_CATEGORIES:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=(
                        f"Invalid vehicle category {cleaned!r}. "
                        f"Allowed categories: {', '.join(VEHICLE_CATEGORIES)}."
                    ),
                )
            if cleaned not in parsed:
                parsed.append(cleaned)
    return parsed


def _order_clauses(sort_by: VehicleSortOption) -> tuple[Any, ...]:
    """Return portable SQL ORDER BY clauses with nulls-last behavior for descending sorts."""
    tie_breakers = (
        sa.func.lower(Vehicle.make).asc(),
        sa.func.lower(Vehicle.model).asc(),
        sa.func.lower(sa.func.coalesce(Vehicle.variant, "")).asc(),
        Vehicle.id.asc(),
    )
    if sort_by == "range_desc":
        return (
            sa.case((Vehicle.claimed_range_km.is_(None), 1), else_=0).asc(),
            Vehicle.claimed_range_km.desc(),
            *tie_breakers,
        )
    if sort_by == "battery_desc":
        return (
            sa.case((Vehicle.battery_capacity_kwh.is_(None), 1), else_=0).asc(),
            Vehicle.battery_capacity_kwh.desc(),
            *tie_breakers,
        )
    if sort_by == "year_desc":
        return (
            sa.case((Vehicle.model_year.is_(None), 1), else_=0).asc(),
            Vehicle.model_year.desc(),
            *tie_breakers,
        )
    return tie_breakers


@router.get(
    "",
    response_model=VehicleListResponse,
    summary="Search, filter, sort, and paginate the Global EV catalog",
)
def list_vehicles(
    q: str | None = Query(
        default=None,
        description="Case-insensitive keyword search across make, model, variant, country, and category",
    ),
    category: list[str] | None = Query(
        default=None,
        description="Filter by EV category (repeated or comma-separated)",
    ),
    market_country: str | None = Query(
        default=None,
        description="Case-insensitive filter by vehicle market/country",
    ),
    connector: str | None = Query(
        default=None,
        description="Case-insensitive filter for supported charging connector",
    ),
    min_range_km: float | None = Query(
        default=None,
        ge=0,
        description="Minimum claimed range in km (vehicles with unknown/null range are excluded)",
    ),
    sort_by: VehicleSortOption = Query(
        default="make",
        description="Sort order: make, range_desc, battery_desc, or year_desc",
    ),
    limit: int = Query(default=24, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> VehicleListResponse:
    """Return matching vehicles, total count, pagination info, and catalog facets."""
    stmt = select(Vehicle).options(selectinload(Vehicle.provenance_records))

    trimmed_q = q.strip() if q else ""
    if trimmed_q:
        like_pattern = _escape_like_pattern(trimmed_q)
        stmt = stmt.where(
            or_(
                Vehicle.make.ilike(like_pattern, escape="\\"),
                Vehicle.model.ilike(like_pattern, escape="\\"),
                Vehicle.variant.ilike(like_pattern, escape="\\"),
                Vehicle.market_country.ilike(like_pattern, escape="\\"),
                sa.cast(Vehicle.category, sa.String).ilike(like_pattern, escape="\\"),
            )
        )

    parsed_categories = _parse_category_filters(category)
    if parsed_categories:
        stmt = stmt.where(Vehicle.category.in_(parsed_categories))

    trimmed_country = market_country.strip() if market_country else ""
    if trimmed_country:
        country_pattern = _escape_like_pattern(trimmed_country)
        stmt = stmt.where(
            Vehicle.market_country.is_not(None),
            Vehicle.market_country.ilike(country_pattern, escape="\\"),
        )

    if min_range_km is not None:
        stmt = stmt.where(
            Vehicle.claimed_range_km.is_not(None),
            Vehicle.claimed_range_km >= min_range_km,
        )

    stmt = stmt.order_by(*_order_clauses(sort_by))
    vehicles = list(db.scalars(stmt).all())

    # Filter supported_connectors in Python so SQLite and PostgreSQL behave identically
    # without dialect-specific JSON containment operators.
    trimmed_connector = connector.strip().lower() if connector else ""
    if trimmed_connector:
        filtered: list[Vehicle] = []
        for vehicle in vehicles:
            connectors = _extract_connectors(vehicle.supported_connectors)
            if connectors and any(item.lower() == trimmed_connector for item in connectors):
                filtered.append(vehicle)
        vehicles = filtered

    total = len(vehicles)
    paged_vehicles = vehicles[offset : offset + limit]
    available_facets = _compute_available_facets(db)

    return VehicleListResponse(
        items=[_to_vehicle_summary(vehicle) for vehicle in paged_vehicles],
        total=total,
        limit=limit,
        offset=offset,
        available_facets=available_facets,
    )


@router.get(
    "/compare",
    response_model=VehicleCompareResponse,
    summary="Compare 2 to 4 electric vehicles side by side with provenance citations",
)
def compare_vehicles(
    ids: list[str] = Query(
        ...,
        description="2 to 4 vehicle IDs (repeated or comma-separated)",
    ),
    db: Session = Depends(get_db),
) -> VehicleCompareResponse:
    """Return ordered full vehicle details and comparison field metadata for 2–4 EVs."""
    vehicle_ids: list[int] = []
    seen_ids: set[int] = set()

    for raw_item in ids:
        for raw_token in raw_item.split(","):
            token = raw_token.strip()
            if not token:
                continue
            try:
                parsed_id = int(token)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Invalid non-integer vehicle ID {token!r} in compare query.",
                ) from exc
            if parsed_id not in seen_ids:
                seen_ids.add(parsed_id)
                vehicle_ids.append(parsed_id)

    if len(vehicle_ids) < 2 or len(vehicle_ids) > 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "Compare endpoint requires between 2 and 4 unique vehicle IDs; "
                f"received {len(vehicle_ids)}."
            ),
        )

    stmt = (
        select(Vehicle)
        .where(Vehicle.id.in_(vehicle_ids))
        .options(selectinload(Vehicle.provenance_records))
    )
    rows = db.scalars(stmt).all()
    vehicles_by_id = {vehicle.id: vehicle for vehicle in rows}
    missing_ids = [vid for vid in vehicle_ids if vid not in vehicles_by_id]
    if missing_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Vehicle ID(s) not found: {missing_ids}",
        )

    ordered_vehicles = [_to_vehicle_detail(vehicles_by_id[vid]) for vid in vehicle_ids]
    return VehicleCompareResponse(
        vehicles=ordered_vehicles,
        comparison_fields=list(COMPARISON_FIELDS),
    )


@router.get(
    "/{vehicle_id}",
    response_model=VehicleDetailResponse,
    summary="Get full EV specifications and per-spec provenance citations",
)
def get_vehicle_detail(
    vehicle_id: int,
    db: Session = Depends(get_db),
) -> VehicleDetailResponse:
    """Return full specs, 3D fallback flags, and per-spec provenance for one EV."""
    stmt = (
        select(Vehicle)
        .where(Vehicle.id == vehicle_id)
        .options(selectinload(Vehicle.provenance_records))
    )
    vehicle = db.scalar(stmt)
    if vehicle is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Vehicle with id={vehicle_id} was not found.",
        )
    return _to_vehicle_detail(vehicle)
