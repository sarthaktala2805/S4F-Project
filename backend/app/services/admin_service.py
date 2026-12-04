"""Service layer for community data-correction reports and role-protected Admin governance."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sys
from typing import Any

import sqlalchemy as sa
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

_BACKEND_ROOT = Path(__file__).resolve().parents[2]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.api.v1.vehicles import _to_vehicle_detail
from app.models.dashboard import SavedRoute
from app.models.ml_model import MLModel
from app.models.report import REPORT_STATUSES, REPORT_TARGET_TYPES, Report
from app.models.sdg import (
    SDG_COLLAB_STATUSES,
    SDG_VERIFICATION_STATUSES,
    SDGCollaboration,
    SDGPartner,
)
from app.models.station import ChargingStation
from app.models.user import USER_ROLES, User
from app.models.vehicle import PROVENANCE_STATUSES, Vehicle, VehicleSpecProvenance
from app.schemas.admin import (
    AdminMLEvaluateRequest,
    AdminMLModelListResponse,
    AdminOverviewResponse,
    AdminProvenanceUpsert,
    AdminSDGCollaborationStatusUpdate,
    AdminSDGVerifyUpdate,
    AdminStationCreate,
    AdminStationUpdate,
    AdminUserListResponse,
    AdminUserUpdate,
    AdminVehicleCreate,
    AdminVehicleUpdate,
    ReportCreate,
    ReportResponse,
    ReportReviewUpdate,
)
from app.schemas.auth import UserResponse
from app.schemas.predict import MLModelResponse
from app.schemas.sdg import SDGCollaborationResponse, SDGPartnerResponse
from app.schemas.station import ChargingStationResponse
from app.schemas.vehicle import VehicleDetailResponse
from app.seeds.station_seed_loader import sync_station_connectors
from app.services.sdg_service import _to_collaboration_response, _to_partner_response
from app.services.station_finder import _to_station_response

ADMIN_ML_POLICY_NOTICE = (
    "VoltPath trains and evaluates ML models exclusively on authentic real-world open telemetry "
    "(gsoh/VED). Synthetic test fixtures (dataset_origin='synthetic_test_fixture') are strictly "
    "blocked from production activation, metrics are never fabricated when local VED datasets are "
    "missing, and unsupported EV categories fall back transparently to the Physics-Based Energy Calculator."
)


class AdminNotFoundError(LookupError):
    """Raised when a requested report or admin-managed resource does not exist."""


class AdminValidationError(ValueError):
    """Raised when an admin or report payload violates domain integrity or honesty rules."""


def _escape_like_pattern(value: str) -> str:
    """Escape SQL LIKE wildcards so literal user terms match predictably."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _normalize_utc(value: datetime | None) -> datetime | None:
    """Normalize naive or aware timestamps to timezone-aware UTC datetimes."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _validate_enum_filter(
    raw_value: str | None,
    allowed_values: tuple[str, ...],
    field_label: str,
) -> str | None:
    """Normalize an optional query filter and reject unsupported enum values."""
    if raw_value is None:
        return None
    cleaned = raw_value.strip().lower()
    if not cleaned:
        return None
    if cleaned not in allowed_values:
        raise AdminValidationError(
            f"Invalid {field_label} {cleaned!r}; allowed values: {', '.join(allowed_values)}."
        )
    return cleaned


def _to_report_response(row: Report) -> ReportResponse:
    """Serialize a Report ORM row with optional reporter email and UTC timestamps."""
    reporter_email = row.reporter.email if row.reporter is not None else None
    created_at = _normalize_utc(row.created_at) or datetime.now(timezone.utc)
    return ReportResponse(
        id=row.id,
        reporter_user_id=row.reporter_user_id,
        reporter_email=reporter_email,
        target_type=row.target_type,  # type: ignore[arg-type]
        target_id=row.target_id,
        field_name=row.field_name,
        suggested_value=row.suggested_value,
        description=row.description,
        source_url=row.source_url,
        status=row.status,  # type: ignore[arg-type]
        admin_notes=row.admin_notes,
        reviewed_by_user_id=row.reviewed_by_user_id,
        reviewed_at=_normalize_utc(row.reviewed_at),
        created_at=created_at,
    )


def _reload_report(db: Session, report_id: int) -> Report:
    row = db.scalar(
        select(Report)
        .options(selectinload(Report.reporter))
        .where(Report.id == report_id)
    )
    assert row is not None
    return row


def _reload_vehicle(db: Session, vehicle_id: int) -> Vehicle:
    row = db.scalar(
        select(Vehicle)
        .options(selectinload(Vehicle.provenance_records))
        .where(Vehicle.id == vehicle_id)
    )
    assert row is not None
    return row


def _reload_station(db: Session, station_id: int) -> ChargingStation:
    row = db.scalar(
        select(ChargingStation)
        .options(selectinload(ChargingStation.connectors))
        .where(ChargingStation.id == station_id)
    )
    assert row is not None
    return row


def submit_report(
    db: Session,
    current_user: User,
    payload: ReportCreate,
) -> ReportResponse:
    """Create a community data-correction report after verifying any specified target_id."""
    if payload.target_id is not None:
        if payload.target_type == "vehicle":
            if db.get(Vehicle, payload.target_id) is None:
                raise AdminNotFoundError(f"Vehicle with id={payload.target_id} was not found.")
        elif payload.target_type == "station":
            if db.get(ChargingStation, payload.target_id) is None:
                raise AdminNotFoundError(
                    f"Charging station with id={payload.target_id} was not found."
                )
        elif payload.target_type == "route":
            if db.get(SavedRoute, payload.target_id) is None:
                raise AdminNotFoundError(f"Saved route with id={payload.target_id} was not found.")

    row = Report(
        reporter_user_id=current_user.id,
        target_type=payload.target_type,
        target_id=payload.target_id,
        field_name=payload.field_name,
        suggested_value=payload.suggested_value,
        description=payload.description,
        source_url=payload.source_url,
        status="open",
    )
    db.add(row)
    db.commit()
    return _to_report_response(_reload_report(db, row.id))


def list_user_reports(db: Session, user_id: int) -> list[ReportResponse]:
    """List reports submitted by the authenticated user ordered newest-first."""
    stmt = (
        select(Report)
        .options(selectinload(Report.reporter))
        .where(Report.reporter_user_id == user_id)
        .order_by(Report.created_at.desc(), Report.id.desc())
    )
    rows = db.scalars(stmt).all()
    return [_to_report_response(row) for row in rows]


def admin_list_reports(
    db: Session,
    *,
    status: str | None = None,
    target_type: str | None = None,
) -> list[ReportResponse]:
    """List all community data-correction reports with optional status/target filters."""
    normalized_status = _validate_enum_filter(status, REPORT_STATUSES, "status")
    normalized_target = _validate_enum_filter(target_type, REPORT_TARGET_TYPES, "target_type")

    stmt = select(Report).options(selectinload(Report.reporter))
    if normalized_status is not None:
        stmt = stmt.where(Report.status == normalized_status)
    if normalized_target is not None:
        stmt = stmt.where(Report.target_type == normalized_target)

    stmt = stmt.order_by(
        sa.case(
            (Report.status == "open", 0),
            (Report.status == "under_review", 1),
            else_=2,
        ).asc(),
        Report.created_at.desc(),
        Report.id.desc(),
    )
    rows = db.scalars(stmt).all()
    return [_to_report_response(row) for row in rows]


def admin_review_report(
    db: Session,
    admin_user: User,
    report_id: int,
    payload: ReportReviewUpdate,
) -> ReportResponse:
    """Update a report's moderation status/notes and record reviewing admin audit fields."""
    row = db.get(Report, report_id)
    if row is None:
        raise AdminNotFoundError(f"Report with id={report_id} was not found.")

    row.status = payload.status
    if "admin_notes" in payload.model_fields_set:
        row.admin_notes = payload.admin_notes
    row.reviewed_by_user_id = admin_user.id
    row.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    return _to_report_response(_reload_report(db, row.id))


def get_admin_overview(db: Session) -> AdminOverviewResponse:
    """Aggregate platform governance counts across users, EVs, stations, SDG, reports, and ML."""
    users_count = int(db.scalar(select(func.count()).select_from(User)) or 0)
    active_users_count = int(
        db.scalar(select(func.count()).select_from(User).where(User.is_active.is_(True))) or 0
    )
    vehicles_count = int(db.scalar(select(func.count()).select_from(Vehicle)) or 0)
    stations_count = int(db.scalar(select(func.count()).select_from(ChargingStation)) or 0)
    live_verified_stations_count = int(
        db.scalar(
            select(func.count())
            .select_from(ChargingStation)
            .where(ChargingStation.is_live_verified.is_(True))
        )
        or 0
    )
    sdg_partners_count = int(db.scalar(select(func.count()).select_from(SDGPartner)) or 0)
    pending_sdg_partners_count = int(
        db.scalar(
            select(func.count())
            .select_from(SDGPartner)
            .where(SDGPartner.verification_status == "pending")
        )
        or 0
    )
    sdg_collaborations_count = int(
        db.scalar(select(func.count()).select_from(SDGCollaboration)) or 0
    )
    total_reports_count = int(db.scalar(select(func.count()).select_from(Report)) or 0)
    open_reports_count = int(
        db.scalar(
            select(func.count()).select_from(Report).where(Report.status == "open")
        )
        or 0
    )
    ml_models_count = int(db.scalar(select(func.count()).select_from(MLModel)) or 0)
    active_ml_model_version = db.scalar(
        select(MLModel.version)
        .where(MLModel.is_active.is_(True))
        .order_by(MLModel.trained_at.desc(), MLModel.id.desc())
        .limit(1)
    )

    provenance_status_counts: dict[str, int] = {status_name: 0 for status_name in PROVENANCE_STATUSES}
    prov_rows = db.execute(
        select(
            VehicleSpecProvenance.provenance_status,
            func.count(),
        ).group_by(VehicleSpecProvenance.provenance_status)
    ).all()
    for status_name, count_val in prov_rows:
        provenance_status_counts[str(status_name)] = int(count_val)

    return AdminOverviewResponse(
        users_count=users_count,
        active_users_count=active_users_count,
        vehicles_count=vehicles_count,
        stations_count=stations_count,
        live_verified_stations_count=live_verified_stations_count,
        sdg_partners_count=sdg_partners_count,
        pending_sdg_partners_count=pending_sdg_partners_count,
        sdg_collaborations_count=sdg_collaborations_count,
        total_reports_count=total_reports_count,
        open_reports_count=open_reports_count,
        ml_models_count=ml_models_count,
        active_ml_model_version=active_ml_model_version,
        provenance_status_counts=provenance_status_counts,
    )


def _upsert_vehicle_provenance_entries(
    db: Session,
    vehicle_id: int,
    entries: list[AdminProvenanceUpsert],
) -> None:
    """Upsert VehicleSpecProvenance rows by (vehicle_id, field_name) without fabricating specs."""
    seen_fields: set[str] = set()
    for entry in entries:
        if entry.field_name in seen_fields:
            raise AdminValidationError(
                f"Duplicate provenance entry for field_name={entry.field_name!r} in request."
            )
        seen_fields.add(entry.field_name)

    existing_by_field = {
        row.field_name: row
        for row in db.scalars(
            select(VehicleSpecProvenance).where(VehicleSpecProvenance.vehicle_id == vehicle_id)
        ).all()
    }

    for entry in entries:
        verified_at = _normalize_utc(entry.last_verified_at)
        if verified_at is None and entry.provenance_status == "verified":
            verified_at = datetime.now(timezone.utc)

        row = existing_by_field.get(entry.field_name)
        if row is None:
            row = VehicleSpecProvenance(
                vehicle_id=vehicle_id,
                field_name=entry.field_name,
                provenance_status=entry.provenance_status,
                source_url=entry.source_url,
                source_type=entry.source_type,
                market_country=entry.market_country,
                model_year=entry.model_year,
                last_verified_at=verified_at,
                notes=entry.notes,
            )
            db.add(row)
        else:
            row.provenance_status = entry.provenance_status
            row.source_url = entry.source_url
            row.source_type = entry.source_type
            row.market_country = entry.market_country
            row.model_year = entry.model_year
            row.last_verified_at = verified_at
            row.notes = entry.notes


def admin_create_vehicle(
    db: Session,
    payload: AdminVehicleCreate,
) -> VehicleDetailResponse:
    """Create a Vehicle row preserving nullability for all unverified technical specifications."""
    vehicle = Vehicle(
        make=payload.make,
        model=payload.model,
        variant=payload.variant,
        model_year=payload.model_year,
        market_country=payload.market_country,
        category=payload.category,
        battery_capacity_kwh=payload.battery_capacity_kwh,
        usable_battery_kwh=payload.usable_battery_kwh,
        claimed_range_km=payload.claimed_range_km,
        range_test_cycle=payload.range_test_cycle,
        motor_power_kw=payload.motor_power_kw,
        curb_weight_kg=payload.curb_weight_kg,
        drag_coefficient=payload.drag_coefficient,
        frontal_area_m2=payload.frontal_area_m2,
        max_ac_kw=payload.max_ac_kw,
        max_dc_kw=payload.max_dc_kw,
        supported_connectors=payload.supported_connectors,
        model_3d_category=payload.model_3d_category or payload.category,
        model_3d_asset_url=payload.model_3d_asset_url,
        is_generic_3d_fallback=payload.is_generic_3d_fallback,
    )
    db.add(vehicle)
    db.flush()

    if payload.provenance:
        _upsert_vehicle_provenance_entries(db, vehicle.id, payload.provenance)

    db.commit()
    return _to_vehicle_detail(_reload_vehicle(db, vehicle.id))


def admin_update_vehicle(
    db: Session,
    vehicle_id: int,
    payload: AdminVehicleUpdate,
) -> VehicleDetailResponse:
    """Partially update an EV and optionally upsert provenance entries without auto-filling nulls."""
    vehicle = db.get(Vehicle, vehicle_id)
    if vehicle is None:
        raise AdminNotFoundError(f"Vehicle with id={vehicle_id} was not found.")

    updates = payload.model_dump(exclude_unset=True, exclude={"provenance"})
    effective_battery = updates.get("battery_capacity_kwh", vehicle.battery_capacity_kwh)
    effective_usable = updates.get("usable_battery_kwh", vehicle.usable_battery_kwh)
    if (
        effective_battery is not None
        and effective_usable is not None
        and effective_usable > effective_battery
    ):
        raise AdminValidationError("usable_battery_kwh cannot exceed battery_capacity_kwh.")

    for field_name, value in updates.items():
        setattr(vehicle, field_name, value)

    if payload.provenance is not None:
        _upsert_vehicle_provenance_entries(db, vehicle.id, payload.provenance)

    db.commit()
    return _to_vehicle_detail(_reload_vehicle(db, vehicle.id))


def admin_delete_vehicle(db: Session, vehicle_id: int) -> None:
    """Delete an EV catalog entry by ID."""
    vehicle = db.get(Vehicle, vehicle_id)
    if vehicle is None:
        raise AdminNotFoundError(f"Vehicle with id={vehicle_id} was not found.")
    db.delete(vehicle)
    db.commit()


def _validate_station_live_honesty(
    *,
    is_live_verified: bool,
    availability_status: str,
    last_live_check_at: datetime | None,
) -> None:
    """Enforce static-vs-live charger separation (REQ-14 / ADR-007)."""
    if not is_live_verified and availability_status not in ("unknown", "unavailable"):
        raise AdminValidationError(
            "Cannot mark availability_status as available/occupied/offline when is_live_verified is false."
        )
    if is_live_verified and last_live_check_at is None:
        raise AdminValidationError(
            "last_live_check_at is required when is_live_verified is true."
        )


def admin_create_station(
    db: Session,
    payload: AdminStationCreate,
) -> ChargingStationResponse:
    """Create a charging station while enforcing static-vs-live availability honesty."""
    normalized_live_check = _normalize_utc(payload.last_live_check_at)
    _validate_station_live_honesty(
        is_live_verified=payload.is_live_verified,
        availability_status=payload.availability_status,
        last_live_check_at=normalized_live_check,
    )

    station = ChargingStation(
        name=payload.name,
        operator=payload.operator,
        city=payload.city,
        state=payload.state,
        country=payload.country,
        latitude=payload.latitude,
        longitude=payload.longitude,
        address=payload.address,
        access_type=payload.access_type,
        static_provenance_status=payload.static_provenance_status,
        source_url=payload.source_url,
        source_type=payload.source_type,
        last_verified_at=_normalize_utc(payload.last_verified_at),
        availability_status=payload.availability_status,
        is_live_verified=payload.is_live_verified,
        last_live_check_at=normalized_live_check,
    )
    db.add(station)
    db.flush()

    if payload.connectors:
        connector_specs = [
            (conn.connector_type, conn.power_kw, conn.count, conn.provenance_status)
            for conn in payload.connectors
        ]
        sync_station_connectors(db, station, connector_specs)

    db.commit()
    return _to_station_response(_reload_station(db, station.id))


def admin_update_station(
    db: Session,
    station_id: int,
    payload: AdminStationUpdate,
) -> ChargingStationResponse:
    """Partially update a charging station and optionally sync connectors."""
    station = db.get(ChargingStation, station_id)
    if station is None:
        raise AdminNotFoundError(f"Charging station with id={station_id} was not found.")

    updates = payload.model_dump(exclude_unset=True, exclude={"connectors"})
    if "last_verified_at" in updates:
        updates["last_verified_at"] = _normalize_utc(updates["last_verified_at"])
    if "last_live_check_at" in updates:
        updates["last_live_check_at"] = _normalize_utc(updates["last_live_check_at"])

    effective_live = bool(updates.get("is_live_verified", station.is_live_verified))
    effective_avail = str(updates.get("availability_status", station.availability_status))
    effective_live_check = updates.get("last_live_check_at", station.last_live_check_at)
    _validate_station_live_honesty(
        is_live_verified=effective_live,
        availability_status=effective_avail,
        last_live_check_at=effective_live_check,
    )

    for field_name, value in updates.items():
        setattr(station, field_name, value)

    if payload.connectors is not None:
        connector_specs = [
            (conn.connector_type, conn.power_kw, conn.count, conn.provenance_status)
            for conn in payload.connectors
        ]
        sync_station_connectors(db, station, connector_specs)

    db.commit()
    return _to_station_response(_reload_station(db, station.id))


def admin_delete_station(db: Session, station_id: int) -> None:
    """Delete a charging station entry by ID."""
    station = db.get(ChargingStation, station_id)
    if station is None:
        raise AdminNotFoundError(f"Charging station with id={station_id} was not found.")
    db.delete(station)
    db.commit()


def admin_list_users(
    db: Session,
    *,
    q: str | None = None,
    role: str | None = None,
    is_active: bool | None = None,
    limit: int = 100,
    offset: int = 0,
) -> AdminUserListResponse:
    """List user accounts (excluding password hashes) with optional role/active/search filters."""
    normalized_role = _validate_enum_filter(role, USER_ROLES, "role")
    stmt = select(User)

    trimmed_q = q.strip() if q else ""
    if trimmed_q:
        like_pattern = _escape_like_pattern(trimmed_q)
        stmt = stmt.where(
            or_(
                User.email.ilike(like_pattern, escape="\\"),
                User.full_name.ilike(like_pattern, escape="\\"),
            )
        )

    if normalized_role is not None:
        stmt = stmt.where(User.role == normalized_role)

    if is_active is not None:
        stmt = stmt.where(User.is_active.is_(is_active))

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(User.created_at.desc(), User.id.asc()).limit(limit).offset(offset)
    ).all()
    return AdminUserListResponse(
        items=[UserResponse.model_validate(row) for row in rows],
        total=total,
    )


def admin_update_user(
    db: Session,
    admin_user: User,
    target_user_id: int,
    payload: AdminUserUpdate,
) -> UserResponse:
    """Update a user's role or active status while preventing admin self-demotion/deactivation."""
    target_user = db.get(User, target_user_id)
    if target_user is None:
        raise AdminNotFoundError(f"User with id={target_user_id} was not found.")

    if target_user_id == admin_user.id and (
        payload.is_active is False
        or (payload.role is not None and payload.role != "admin")
    ):
        raise AdminValidationError(
            "Administrators cannot demote or deactivate their own account."
        )

    updates = payload.model_dump(exclude_unset=True)
    if "role" in updates:
        target_user.role = updates["role"]
    if "is_active" in updates:
        target_user.is_active = bool(updates["is_active"])

    db.commit()
    db.refresh(target_user)
    return UserResponse.model_validate(target_user)


def admin_list_sdg_partners(
    db: Session,
    *,
    verification_status: str | None = None,
    q: str | None = None,
) -> list[SDGPartnerResponse]:
    """List SDG 17 partner profiles with pending organizations prioritized for moderation."""
    normalized_verification = _validate_enum_filter(
        verification_status, SDG_VERIFICATION_STATUSES, "verification_status"
    )
    stmt = select(SDGPartner).options(selectinload(SDGPartner.collaborations))

    trimmed_q = q.strip() if q else ""
    if trimmed_q:
        like_pattern = _escape_like_pattern(trimmed_q)
        stmt = stmt.where(
            or_(
                SDGPartner.organization_name.ilike(like_pattern, escape="\\"),
                SDGPartner.city.ilike(like_pattern, escape="\\"),
                SDGPartner.country.ilike(like_pattern, escape="\\"),
            )
        )

    if normalized_verification is not None:
        stmt = stmt.where(SDGPartner.verification_status == normalized_verification)

    stmt = stmt.order_by(
        sa.case(
            (SDGPartner.verification_status == "pending", 0),
            (SDGPartner.verification_status == "verified", 1),
            else_=2,
        ).asc(),
        SDGPartner.created_at.desc(),
        SDGPartner.id.asc(),
    )
    rows = db.scalars(stmt).all()
    return [_to_partner_response(row) for row in rows]


def admin_verify_sdg_partner(
    db: Session,
    partner_id: int,
    payload: AdminSDGVerifyUpdate,
) -> SDGPartnerResponse:
    """Set an SDG 17 partner's verification_status ('pending', 'verified', or 'rejected')."""
    row = db.scalar(
        select(SDGPartner)
        .options(selectinload(SDGPartner.collaborations))
        .where(SDGPartner.id == partner_id)
    )
    if row is None:
        raise AdminNotFoundError(f"SDG partner with id={partner_id} was not found.")

    row.verification_status = payload.verification_status
    db.commit()
    refreshed = db.scalar(
        select(SDGPartner)
        .options(selectinload(SDGPartner.collaborations))
        .where(SDGPartner.id == partner_id)
    )
    assert refreshed is not None
    return _to_partner_response(refreshed)


def admin_list_sdg_collaborations(
    db: Session,
    *,
    status_filter: str | None = None,
    q: str | None = None,
) -> list[SDGCollaborationResponse]:
    """List SDG 17 collaborations for admin moderation."""
    normalized_status = _validate_enum_filter(
        status_filter, SDG_COLLAB_STATUSES, "status"
    )
    stmt = select(SDGCollaboration).options(selectinload(SDGCollaboration.partner))
    trimmed_q = q.strip() if q else ""
    if trimmed_q:
        like_pattern = _escape_like_pattern(trimmed_q)
        stmt = stmt.where(
            or_(
                SDGCollaboration.title.ilike(like_pattern, escape="\\"),
                SDGCollaboration.description.ilike(like_pattern, escape="\\"),
                SDGCollaboration.city.ilike(like_pattern, escape="\\"),
            )
        )
    if normalized_status is not None:
        stmt = stmt.where(SDGCollaboration.status == normalized_status)
    stmt = stmt.order_by(SDGCollaboration.created_at.desc(), SDGCollaboration.id.asc())
    rows = db.scalars(stmt).all()
    return [_to_collaboration_response(row) for row in rows]


def admin_update_sdg_collaboration(
    db: Session,
    collab_id: int,
    payload: AdminSDGCollaborationStatusUpdate,
) -> SDGCollaborationResponse:
    """Update an SDG 17 collaboration status ('open', 'in_progress', 'closed')."""
    row = db.scalar(
        select(SDGCollaboration)
        .options(selectinload(SDGCollaboration.partner))
        .where(SDGCollaboration.id == collab_id)
    )
    if row is None:
        raise AdminNotFoundError(f"SDG collaboration with id={collab_id} was not found.")
    row.status = payload.status
    db.commit()
    refreshed = db.scalar(
        select(SDGCollaboration)
        .options(selectinload(SDGCollaboration.partner))
        .where(SDGCollaboration.id == collab_id)
    )
    assert refreshed is not None
    return _to_collaboration_response(refreshed)


def admin_delete_sdg_collaboration(db: Session, collab_id: int) -> None:
    """Delete an SDG 17 collaboration initiative."""
    row = db.get(SDGCollaboration, collab_id)
    if row is None:
        raise AdminNotFoundError(f"SDG collaboration with id={collab_id} was not found.")
    db.delete(row)
    db.commit()


def admin_list_ml_models(db: Session) -> AdminMLModelListResponse:
    """List all registered empirical MLModel records ordered by active status and recency."""
    stmt = select(MLModel).order_by(
        MLModel.is_active.desc(),
        MLModel.trained_at.desc(),
        MLModel.id.desc(),
    )
    rows = db.scalars(stmt).all()
    models = [MLModelResponse.model_validate(row) for row in rows]
    active_model = next((item for item in models if item.is_active), None)
    return AdminMLModelListResponse(
        models=models,
        active_model=active_model,
        total=len(models),
        policy_notice=ADMIN_ML_POLICY_NOTICE,
    )


def admin_set_ml_model_active(
    db: Session,
    model_id: int,
    is_active: bool,
) -> MLModelResponse:
    """Activate or deactivate an MLModel row while blocking synthetic_test_fixture activation."""
    model = db.get(MLModel, model_id)
    if model is None:
        raise AdminNotFoundError(f"MLModel with id={model_id} was not found.")

    if is_active:
        metrics: dict[str, Any] = model.real_validation_metrics or {}
        origin = str(metrics.get("dataset_origin") or "").strip().lower()
        if (
            origin == "synthetic_test_fixture"
            or "synthetic" in origin
            or "fixture" in origin
        ):
            raise AdminValidationError(
                "Refusing to activate synthetic_test_fixture ML model in production registry."
            )
        db.execute(sa.update(MLModel).values(is_active=False))
        model.is_active = True
    else:
        model.is_active = False

    db.commit()
    db.refresh(model)
    return MLModelResponse.model_validate(model)


def _resolve_authentic_ved_path(raw_path: str) -> Path:
    """Resolve an authentic gsoh/VED path inside backend/ or explicit existing paths."""
    cleaned = raw_path.strip()
    lower_cleaned = cleaned.lower()
    if "synthetic" in lower_cleaned or "fixture" in lower_cleaned:
        raise AdminValidationError(
            f"Refusing synthetic or fixture telemetry path {raw_path!r}. "
            "Download authentic gsoh/VED static XLSX/CSV and dynamic weekly CSV files locally."
        )

    candidate = Path(cleaned)
    if candidate.is_absolute():
        resolved = candidate.resolve()
        if resolved.is_file():
            return resolved
    else:
        for base_dir in (_BACKEND_ROOT, Path.cwd()):
            resolved = (base_dir / candidate).resolve()
            if resolved.is_file():
                return resolved

    raise AdminValidationError(
        f"Authentic gsoh/VED file not found at {raw_path!r}. "
        "Authentic gsoh/VED files must be downloaded locally before evaluation — "
        "VoltPath never fabricates ML validation metrics."
    )


def admin_evaluate_real_ved_model(
    db: Session,
    payload: AdminMLEvaluateRequest,
) -> MLModelResponse:
    """Train, evaluate, and register an authentic gsoh/VED model without ever fabricating metrics."""
    lower_version = payload.version.strip().lower()
    if "synthetic" in lower_version or "fixture" in lower_version:
        raise AdminValidationError(
            "Refusing version label marked as synthetic or fixture in production ML registry."
        )

    static_file = _resolve_authentic_ved_path(payload.static_path)
    dynamic_files = [_resolve_authentic_ved_path(path) for path in payload.dynamic_paths]

    try:
        from ml.train_ved_energy_model import (
            ingest_ved_dynamic_telemetry,
            load_ved_static_metadata,
            register_ml_model_in_db,
            train_and_evaluate_ved_model,
        )
    except ImportError as exc:
        raise AdminValidationError(
            f"Empirical VED training pipeline dependencies could not be loaded: {exc}"
        ) from exc

    try:
        static_df = load_ved_static_metadata(static_file)
        trips_df = ingest_ved_dynamic_telemetry(
            csv_paths=dynamic_files,
            static_df=static_df,
            include_phev=payload.include_phev,
        )
        source_names = [static_file.name, *[p.name for p in dynamic_files]]
        result = train_and_evaluate_ved_model(
            trips_df=trips_df,
            version=payload.version,
            dataset_origin="authentic_ved",
            source_files=source_names,
            include_phev=payload.include_phev,
        )
        model = register_ml_model_in_db(
            db=db,
            result=result,
            activate=payload.activate,
            allow_fixture_for_test=False,
        )
    except (FileNotFoundError, ValueError, RuntimeError) as exc:
        raise AdminValidationError(str(exc)) from exc

    return MLModelResponse.model_validate(model)
