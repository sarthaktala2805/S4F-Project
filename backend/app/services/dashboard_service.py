"""Ownership-enforced User Dashboard service layer and personal energy analytics."""

from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, TypeVar

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, selectinload

from app.models.dashboard import CALCULATION_METHODS, Journey, SavedRoute, UserVehicle
from app.models.user import User
from app.models.vehicle import VEHICLE_CATEGORIES, Vehicle
from app.schemas.auth import UserResponse
from app.schemas.dashboard import (
    CategoryEnergyBreakdown,
    DashboardSummaryResponse,
    EnergyAnalyticsSummary,
    JourneyAnalyticsPoint,
    JourneyCreate,
    JourneyResponse,
    JourneyUpdate,
    MethodEnergyBreakdown,
    SavedRouteCreate,
    SavedRouteResponse,
    UserVehicleCreate,
    UserVehicleResponse,
    UserVehicleUpdate,
)
from app.schemas.geojson import GeoJsonLineString
from app.services.energy_physics import build_vehicle_label

ModelT = TypeVar("ModelT", UserVehicle, SavedRoute, Journey)


class DashboardNotFoundError(LookupError):
    """Raised when a requested dashboard or catalog resource does not exist."""


class DashboardOwnershipError(PermissionError):
    """Raised when a user attempts to access or mutate another user's resource."""


def _normalize_utc(value: datetime | None) -> datetime:
    """Return a timezone-aware UTC datetime, defaulting to current UTC time."""
    if value is None:
        return datetime.now(timezone.utc)
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _get_owned_entity(
    db: Session,
    model_cls: type[ModelT],
    entity_id: int,
    user_id: int,
    entity_label: str,
) -> ModelT:
    """Fetch a dashboard record and enforce strict per-user ownership (404 vs 403)."""
    row = db.get(model_cls, entity_id)
    if row is None:
        raise DashboardNotFoundError(f"{entity_label} with id={entity_id} was not found.")
    if row.user_id != user_id:
        raise DashboardOwnershipError(
            f"You do not have permission to access {entity_label.lower()} id={entity_id}."
        )
    return row


def _get_catalog_vehicle_or_404(db: Session, vehicle_id: int) -> Vehicle:
    """Verify that a referenced catalog Vehicle exists."""
    vehicle = db.get(Vehicle, vehicle_id)
    if vehicle is None:
        raise DashboardNotFoundError(f"Catalog vehicle with id={vehicle_id} was not found.")
    return vehicle


def _compute_wh_per_km(kwh: float, distance_km: float) -> float:
    """Convert kWh over distance_km into Wh/km rounded to 2 decimal places."""
    if distance_km <= 0.0:
        return 0.0
    return round((kwh * 1000.0) / distance_km, 2)


def _reload_user_vehicle(db: Session, user_vehicle_id: int) -> UserVehicle:
    row = db.scalar(
        select(UserVehicle)
        .options(selectinload(UserVehicle.vehicle))
        .where(UserVehicle.id == user_vehicle_id)
    )
    assert row is not None
    return row


def _reload_saved_route(db: Session, route_id: int) -> SavedRoute:
    row = db.scalar(
        select(SavedRoute)
        .options(selectinload(SavedRoute.vehicle))
        .where(SavedRoute.id == route_id)
    )
    assert row is not None
    return row


def _reload_journey(db: Session, journey_id: int) -> Journey:
    row = db.scalar(
        select(Journey)
        .options(selectinload(Journey.vehicle))
        .where(Journey.id == journey_id)
    )
    assert row is not None
    return row


def _to_saved_route_response(row: SavedRoute) -> SavedRouteResponse:
    vehicle_label = build_vehicle_label(row.vehicle) if row.vehicle is not None else None
    return SavedRouteResponse(
        id=row.id,
        user_id=row.user_id,
        vehicle_id=row.vehicle_id,
        vehicle_label=vehicle_label,
        name=row.name,
        origin_label=row.origin_label,
        destination_label=row.destination_label,
        origin_lat=row.origin_lat,
        origin_lon=row.origin_lon,
        destination_lat=row.destination_lat,
        destination_lon=row.destination_lon,
        route_geojson=GeoJsonLineString.model_validate(row.route_geojson),
        strategy=row.strategy,  # type: ignore[arg-type]
        provider=row.provider,
        distance_km=row.distance_km,
        duration_min=row.duration_min,
        predicted_kwh=row.predicted_kwh,
        calculation_method=row.calculation_method,  # type: ignore[arg-type]
        starting_soc_percent=row.starting_soc_percent,
        estimated_end_soc_percent=row.estimated_end_soc_percent,
        notes=row.notes,
        created_at=_normalize_utc(row.created_at),
    )


def _to_journey_response(row: Journey) -> JourneyResponse:
    vehicle_label = build_vehicle_label(row.vehicle) if row.vehicle is not None else None
    wh_per_km_predicted = _compute_wh_per_km(row.predicted_kwh, row.distance_km)
    wh_per_km_actual = (
        _compute_wh_per_km(float(row.actual_kwh), row.distance_km)
        if row.actual_kwh is not None
        else None
    )
    route_geojson = (
        GeoJsonLineString.model_validate(row.route_geojson)
        if row.route_geojson is not None
        else None
    )
    return JourneyResponse(
        id=row.id,
        user_id=row.user_id,
        vehicle_id=row.vehicle_id,
        saved_route_id=row.saved_route_id,
        vehicle_label=vehicle_label,
        title=row.title,
        origin_label=row.origin_label,
        destination_label=row.destination_label,
        route_geojson=route_geojson,
        strategy=row.strategy,  # type: ignore[arg-type]
        distance_km=row.distance_km,
        duration_min=row.duration_min,
        predicted_kwh=row.predicted_kwh,
        actual_kwh=row.actual_kwh,
        calculation_method=row.calculation_method,  # type: ignore[arg-type]
        start_soc_percent=row.start_soc_percent,
        end_soc_percent=row.end_soc_percent,
        ambient_temp_c=row.ambient_temp_c,
        road_condition=row.road_condition,
        notes=row.notes,
        traveled_at=_normalize_utc(row.traveled_at),
        created_at=_normalize_utc(row.created_at),
        wh_per_km_predicted=wh_per_km_predicted,
        wh_per_km_actual=wh_per_km_actual,
    )


def _clear_other_primary_vehicles(
    db: Session,
    user_id: int,
    exclude_user_vehicle_id: int | None = None,
) -> None:
    """Reset is_primary=False on all other garage vehicles for a user in-transaction."""
    stmt = update(UserVehicle).where(
        UserVehicle.user_id == user_id,
        UserVehicle.is_primary.is_(True),
    )
    if exclude_user_vehicle_id is not None:
        stmt = stmt.where(UserVehicle.id != exclude_user_vehicle_id)
    db.execute(stmt.values(is_primary=False))


def list_user_vehicles(db: Session, user_id: int) -> list[UserVehicleResponse]:
    """List the authenticated user's garage EVs ordered with primary vehicle first."""
    rows = db.scalars(
        select(UserVehicle)
        .options(selectinload(UserVehicle.vehicle))
        .where(UserVehicle.user_id == user_id)
        .order_by(UserVehicle.is_primary.desc(), UserVehicle.created_at.desc(), UserVehicle.id.desc())
    ).all()
    return [UserVehicleResponse.model_validate(row) for row in rows]


def add_user_vehicle(
    db: Session,
    user_id: int,
    payload: UserVehicleCreate,
) -> UserVehicleResponse:
    """Add a catalog EV to the user's garage with atomic primary-vehicle toggling."""
    _get_catalog_vehicle_or_404(db, payload.vehicle_id)

    if payload.is_primary:
        _clear_other_primary_vehicles(db, user_id)

    row = UserVehicle(
        user_id=user_id,
        vehicle_id=payload.vehicle_id,
        nickname=payload.nickname,
        current_soc_percent=payload.current_soc_percent,
        is_primary=payload.is_primary,
    )
    db.add(row)
    db.commit()
    return UserVehicleResponse.model_validate(_reload_user_vehicle(db, row.id))


def update_user_vehicle(
    db: Session,
    user_id: int,
    user_vehicle_id: int,
    payload: UserVehicleUpdate,
) -> UserVehicleResponse:
    """Update nickname, current SoC, or primary flag for an owned garage EV."""
    row = _get_owned_entity(db, UserVehicle, user_vehicle_id, user_id, "Garage vehicle")
    updates = payload.model_dump(exclude_unset=True)

    if "is_primary" in updates and updates["is_primary"] is not None:
        new_primary = bool(updates["is_primary"])
        if new_primary:
            _clear_other_primary_vehicles(db, user_id, exclude_user_vehicle_id=row.id)
        row.is_primary = new_primary

    if "nickname" in updates:
        row.nickname = updates["nickname"]

    if "current_soc_percent" in updates:
        row.current_soc_percent = updates["current_soc_percent"]

    db.commit()
    return UserVehicleResponse.model_validate(_reload_user_vehicle(db, row.id))


def delete_user_vehicle(db: Session, user_id: int, user_vehicle_id: int) -> None:
    """Remove an owned EV from the user's garage."""
    row = _get_owned_entity(db, UserVehicle, user_vehicle_id, user_id, "Garage vehicle")
    db.delete(row)
    db.commit()


def list_saved_routes(db: Session, user_id: int) -> list[SavedRouteResponse]:
    """List the authenticated user's saved routes newest first."""
    rows = db.scalars(
        select(SavedRoute)
        .options(selectinload(SavedRoute.vehicle))
        .where(SavedRoute.user_id == user_id)
        .order_by(SavedRoute.created_at.desc(), SavedRoute.id.desc())
    ).all()
    return [_to_saved_route_response(row) for row in rows]


def create_saved_route(
    db: Session,
    user_id: int,
    payload: SavedRouteCreate,
) -> SavedRouteResponse:
    """Persist a user-saved EV route with validated GeoJSON LineString geometry."""
    if payload.vehicle_id is not None:
        _get_catalog_vehicle_or_404(db, payload.vehicle_id)

    row = SavedRoute(
        user_id=user_id,
        vehicle_id=payload.vehicle_id,
        name=payload.name,
        origin_label=payload.origin_label,
        destination_label=payload.destination_label,
        origin_lat=payload.origin_lat,
        origin_lon=payload.origin_lon,
        destination_lat=payload.destination_lat,
        destination_lon=payload.destination_lon,
        route_geojson=payload.route_geojson.model_dump(),
        strategy=payload.strategy,
        provider=payload.provider,
        distance_km=payload.distance_km,
        duration_min=payload.duration_min,
        predicted_kwh=payload.predicted_kwh,
        calculation_method=payload.calculation_method,
        starting_soc_percent=payload.starting_soc_percent,
        estimated_end_soc_percent=payload.estimated_end_soc_percent,
        notes=payload.notes,
    )
    db.add(row)
    db.commit()
    return _to_saved_route_response(_reload_saved_route(db, row.id))


def delete_saved_route(db: Session, user_id: int, route_id: int) -> None:
    """Delete an owned saved route."""
    row = _get_owned_entity(db, SavedRoute, route_id, user_id, "Saved route")
    db.delete(row)
    db.commit()


def list_journeys(db: Session, user_id: int) -> list[JourneyResponse]:
    """List the authenticated user's logged journeys newest first."""
    rows = db.scalars(
        select(Journey)
        .options(selectinload(Journey.vehicle))
        .where(Journey.user_id == user_id)
        .order_by(Journey.traveled_at.desc(), Journey.id.desc())
    ).all()
    return [_to_journey_response(row) for row in rows]


def create_journey(
    db: Session,
    user_id: int,
    payload: JourneyCreate,
) -> JourneyResponse:
    """Log an EV journey for the authenticated user, verifying linked vehicle and route ownership."""
    if payload.vehicle_id is not None:
        _get_catalog_vehicle_or_404(db, payload.vehicle_id)

    if payload.saved_route_id is not None:
        _get_owned_entity(db, SavedRoute, payload.saved_route_id, user_id, "Saved route")

    row = Journey(
        user_id=user_id,
        vehicle_id=payload.vehicle_id,
        saved_route_id=payload.saved_route_id,
        title=payload.title,
        origin_label=payload.origin_label,
        destination_label=payload.destination_label,
        route_geojson=payload.route_geojson.model_dump() if payload.route_geojson is not None else None,
        strategy=payload.strategy,
        distance_km=payload.distance_km,
        duration_min=payload.duration_min,
        predicted_kwh=payload.predicted_kwh,
        actual_kwh=payload.actual_kwh,
        calculation_method=payload.calculation_method,
        start_soc_percent=payload.start_soc_percent,
        end_soc_percent=payload.end_soc_percent,
        ambient_temp_c=payload.ambient_temp_c,
        road_condition=payload.road_condition,
        notes=payload.notes,
        traveled_at=_normalize_utc(payload.traveled_at),
    )
    db.add(row)
    db.commit()
    return _to_journey_response(_reload_journey(db, row.id))


def update_journey(
    db: Session,
    user_id: int,
    journey_id: int,
    payload: JourneyUpdate,
) -> JourneyResponse:
    """Update measurements or notes on an owned journey."""
    row = _get_owned_entity(db, Journey, journey_id, user_id, "Journey")
    updates = payload.model_dump(exclude_unset=True)

    for field_name in (
        "title",
        "actual_kwh",
        "duration_min",
        "start_soc_percent",
        "end_soc_percent",
        "notes",
    ):
        if field_name in updates:
            setattr(row, field_name, updates[field_name])

    if "traveled_at" in updates and updates["traveled_at"] is not None:
        row.traveled_at = _normalize_utc(updates["traveled_at"])

    db.commit()
    return _to_journey_response(_reload_journey(db, row.id))


def delete_journey(db: Session, user_id: int, journey_id: int) -> None:
    """Delete an owned journey record."""
    row = _get_owned_entity(db, Journey, journey_id, user_id, "Journey")
    db.delete(row)
    db.commit()


def _aggregate_journey_group(group_journeys: list[Journey]) -> dict[str, Any]:
    """Compute distance, energy totals, and Wh/km averages without division-by-zero."""
    journey_count = len(group_journeys)
    raw_distance = sum(j.distance_km for j in group_journeys)
    raw_predicted = sum(j.predicted_kwh for j in group_journeys)

    actual_trips = [j for j in group_journeys if j.actual_kwh is not None]
    logged_actual_count = len(actual_trips)
    raw_actual = sum(float(j.actual_kwh) for j in actual_trips)
    raw_actual_distance = sum(j.distance_km for j in actual_trips)

    total_actual_kwh = round(raw_actual, 4) if logged_actual_count > 0 else None
    avg_pred_wh_km = (
        round((raw_predicted * 1000.0) / raw_distance, 2)
        if raw_distance > 0.0
        else None
    )
    avg_actual_wh_km = (
        round((raw_actual * 1000.0) / raw_actual_distance, 2)
        if logged_actual_count > 0 and raw_actual_distance > 0.0
        else None
    )

    return {
        "journey_count": journey_count,
        "logged_actual_count": logged_actual_count,
        "total_distance_km": round(raw_distance, 2),
        "total_predicted_kwh": round(raw_predicted, 4),
        "total_actual_kwh": total_actual_kwh,
        "average_predicted_wh_per_km": avg_pred_wh_km,
        "average_actual_wh_per_km": avg_actual_wh_km,
    }


def build_dashboard_summary(db: Session, user: User) -> DashboardSummaryResponse:
    """Aggregate personal garage, saved route counts, and honest energy analytics for user."""
    user_vehicles = db.scalars(
        select(UserVehicle)
        .options(selectinload(UserVehicle.vehicle))
        .where(UserVehicle.user_id == user.id)
        .order_by(UserVehicle.is_primary.desc(), UserVehicle.created_at.desc(), UserVehicle.id.desc())
    ).all()
    garage_vehicle_count = len(user_vehicles)
    primary_row = next((uv for uv in user_vehicles if uv.is_primary), None)
    primary_vehicle = (
        UserVehicleResponse.model_validate(primary_row)
        if primary_row is not None
        else None
    )

    saved_route_count = int(
        db.scalar(
            select(func.count(SavedRoute.id)).where(SavedRoute.user_id == user.id)
        )
        or 0
    )

    journeys = list(
        db.scalars(
            select(Journey)
            .options(selectinload(Journey.vehicle))
            .where(Journey.user_id == user.id)
        ).all()
    )
    journeys.sort(key=lambda row: (_normalize_utc(row.traveled_at), row.id))
    journey_count = len(journeys)

    overall = _aggregate_journey_group(journeys)

    # Compare predicted vs actual strictly over trips that have BOTH predicted_kwh > 0 and actual_kwh logged
    comparable_trips = [
        j for j in journeys if j.actual_kwh is not None and j.predicted_kwh > 0.0
    ]
    if comparable_trips:
        comp_predicted = sum(j.predicted_kwh for j in comparable_trips)
        comp_actual = sum(float(j.actual_kwh) for j in comparable_trips)
        delta_percent = (
            round(((comp_actual - comp_predicted) / comp_predicted) * 100.0, 2)
            if comp_predicted > 0.0
            else None
        )
    else:
        delta_percent = None

    by_method: dict[str, list[Journey]] = defaultdict(list)
    by_category: dict[str, list[Journey]] = defaultdict(list)
    for row in journeys:
        by_method[row.calculation_method].append(row)
        category_key = row.vehicle.category if row.vehicle is not None else "unspecified"
        by_category[category_key].append(row)

    method_breakdown = [
        MethodEnergyBreakdown(
            calculation_method=method,  # type: ignore[arg-type]
            **_aggregate_journey_group(by_method[method]),
        )
        for method in CALCULATION_METHODS
        if by_method[method]
    ]

    ordered_categories = [*VEHICLE_CATEGORIES, "unspecified"]
    category_breakdown = [
        CategoryEnergyBreakdown(
            vehicle_category=category,  # type: ignore[arg-type]
            **_aggregate_journey_group(by_category[category]),
        )
        for category in ordered_categories
        if by_category[category]
    ]

    recent_series = [
        JourneyAnalyticsPoint(
            journey_id=row.id,
            title=row.title,
            traveled_at=_normalize_utc(row.traveled_at),
            distance_km=row.distance_km,
            predicted_kwh=row.predicted_kwh,
            actual_kwh=row.actual_kwh,
            wh_per_km_predicted=_compute_wh_per_km(row.predicted_kwh, row.distance_km),
            wh_per_km_actual=(
                _compute_wh_per_km(float(row.actual_kwh), row.distance_km)
                if row.actual_kwh is not None
                else None
            ),
            calculation_method=row.calculation_method,  # type: ignore[arg-type]
            vehicle_label=build_vehicle_label(row.vehicle) if row.vehicle is not None else None,
        )
        for row in journeys[-20:]
    ]

    analytics = EnergyAnalyticsSummary(
        **overall,
        prediction_vs_actual_delta_percent=delta_percent,
        method_breakdown=method_breakdown,
        category_breakdown=category_breakdown,
        recent_journeys_series=recent_series,
    )

    return DashboardSummaryResponse(
        user=UserResponse.model_validate(user),
        garage_vehicle_count=garage_vehicle_count,
        saved_route_count=saved_route_count,
        journey_count=journey_count,
        primary_vehicle=primary_vehicle,
        analytics=analytics,
    )
