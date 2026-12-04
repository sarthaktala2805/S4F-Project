"""SDG 17 Collaboration Hub service layer: public directory search and role/ownership writes."""

from datetime import datetime, timezone

import sqlalchemy as sa
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.sdg import (
    SDG_COLLAB_STATUSES,
    SDG_COLLAB_TYPES,
    SDG_FOCUS_AREAS,
    SDG_SECTORS,
    SDG_VERIFICATION_STATUSES,
    SDGCollaboration,
    SDGPartner,
)
from app.models.user import User
from app.schemas.sdg import (
    SDGCollaborationCreate,
    SDGCollaborationListResponse,
    SDGCollaborationResponse,
    SDGCollaborationStatus,
    SDGCollaborationType,
    SDGCollaborationUpdate,
    SDGFacetsResponse,
    SDGFocusArea,
    SDGPartnerCreate,
    SDGPartnerDetailResponse,
    SDGPartnerListResponse,
    SDGPartnerResponse,
    SDGPartnerUpdate,
    SDGSector,
    SDGVerificationStatus,
)


class SDGNotFoundError(LookupError):
    """Raised when a requested SDG partner or collaboration record does not exist."""


class SDGOwnershipError(PermissionError):
    """Raised when a user attempts to mutate or link another user's SDG resource."""


class SDGValidationError(ValueError):
    """Raised when query filter parameters fail enum/domain validation."""


def _escape_like_pattern(value: str) -> str:
    """Escape SQL LIKE wildcards so literal user terms match predictably."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _normalize_utc(value: datetime | None) -> datetime:
    """Ensure datetimes are timezone-aware UTC."""
    if value is None:
        return datetime.now(timezone.utc)
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _validate_enum_filter(
    raw_value: str | None,
    allowed_values: tuple[str, ...],
    field_label: str,
) -> str | None:
    """Normalize an optional enum query filter and reject unsupported values."""
    if raw_value is None:
        return None
    cleaned = raw_value.strip().lower()
    if not cleaned:
        return None
    if cleaned not in allowed_values:
        raise SDGValidationError(
            f"Invalid {field_label} {cleaned!r}; allowed values: {', '.join(allowed_values)}."
        )
    return cleaned


def _to_collaboration_response(row: SDGCollaboration) -> SDGCollaborationResponse:
    """Serialize an SDGCollaboration ORM record including optional partner organization name."""
    partner_name = row.partner.organization_name if row.partner is not None else None
    return SDGCollaborationResponse(
        id=row.id,
        partner_id=row.partner_id,
        partner_organization_name=partner_name,
        created_by_user_id=row.created_by_user_id,
        title=row.title,
        summary=row.summary,
        sector=row.sector,  # type: ignore[arg-type]
        sdg_focus_area=row.sdg_focus_area,  # type: ignore[arg-type]
        collaboration_type=row.collaboration_type,  # type: ignore[arg-type]
        region_focus=row.region_focus,
        status=row.status,  # type: ignore[arg-type]
        contact_email=row.contact_email,
        external_url=row.external_url,
        is_seed_sample=row.is_seed_sample,
        created_at=_normalize_utc(row.created_at),
    )


def _to_partner_response(row: SDGPartner) -> SDGPartnerResponse:
    """Serialize an SDGPartner ORM record with linked collaboration count."""
    return SDGPartnerResponse(
        id=row.id,
        owner_user_id=row.owner_user_id,
        organization_name=row.organization_name,
        sector=row.sector,  # type: ignore[arg-type]
        sdg_focus_area=row.sdg_focus_area,  # type: ignore[arg-type]
        country=row.country,
        city=row.city,
        website_url=row.website_url,
        contact_email=row.contact_email,
        description=row.description,
        verification_status=row.verification_status,  # type: ignore[arg-type]
        is_seed_sample=row.is_seed_sample,
        collaboration_count=len(row.collaborations),
        created_at=_normalize_utc(row.created_at),
    )


def _to_partner_detail_response(row: SDGPartner) -> SDGPartnerDetailResponse:
    """Serialize an SDGPartner ORM record with sorted linked collaborations."""
    sorted_collabs = sorted(
        row.collaborations,
        key=lambda item: (_normalize_utc(item.created_at), item.id),
        reverse=True,
    )
    return SDGPartnerDetailResponse(
        id=row.id,
        owner_user_id=row.owner_user_id,
        organization_name=row.organization_name,
        sector=row.sector,  # type: ignore[arg-type]
        sdg_focus_area=row.sdg_focus_area,  # type: ignore[arg-type]
        country=row.country,
        city=row.city,
        website_url=row.website_url,
        contact_email=row.contact_email,
        description=row.description,
        verification_status=row.verification_status,  # type: ignore[arg-type]
        is_seed_sample=row.is_seed_sample,
        collaboration_count=len(sorted_collabs),
        created_at=_normalize_utc(row.created_at),
        collaborations=[_to_collaboration_response(collab) for collab in sorted_collabs],
    )


def compute_sdg_facets(db: Session) -> SDGFacetsResponse:
    """Collect distinct filter facet values present across SDG 17 partners and collaborations."""
    partner_rows = db.execute(
        select(
            SDGPartner.sector,
            SDGPartner.sdg_focus_area,
            SDGPartner.country,
            SDGPartner.verification_status,
        )
    ).all()
    collab_rows = db.execute(
        select(
            SDGCollaboration.sector,
            SDGCollaboration.sdg_focus_area,
            SDGCollaboration.collaboration_type,
            SDGCollaboration.status,
        )
    ).all()

    present_sectors = {row.sector for row in partner_rows} | {row.sector for row in collab_rows}
    present_focus_areas = {row.sdg_focus_area for row in partner_rows} | {
        row.sdg_focus_area for row in collab_rows
    }
    present_verifications = {row.verification_status for row in partner_rows}
    present_collab_types = {row.collaboration_type for row in collab_rows}
    present_collab_statuses = {row.status for row in collab_rows}

    sectors: list[SDGSector] = [
        item for item in SDG_SECTORS if item in present_sectors
    ]  # type: ignore[assignment]
    focus_areas: list[SDGFocusArea] = [
        item for item in SDG_FOCUS_AREAS if item in present_focus_areas
    ]  # type: ignore[assignment]
    verification_statuses: list[SDGVerificationStatus] = [
        item for item in SDG_VERIFICATION_STATUSES if item in present_verifications
    ]  # type: ignore[assignment]
    collaboration_types: list[SDGCollaborationType] = [
        item for item in SDG_COLLAB_TYPES if item in present_collab_types
    ]  # type: ignore[assignment]
    collaboration_statuses: list[SDGCollaborationStatus] = [
        item for item in SDG_COLLAB_STATUSES if item in present_collab_statuses
    ]  # type: ignore[assignment]

    countries = sorted(
        {
            row.country.strip()
            for row in partner_rows
            if row.country and row.country.strip()
        }
    )

    return SDGFacetsResponse(
        sectors=sectors,
        sdg_focus_areas=focus_areas,
        countries=countries,
        verification_statuses=verification_statuses,
        collaboration_types=collaboration_types,
        collaboration_statuses=collaboration_statuses,
    )


def _reload_partner(db: Session, partner_id: int) -> SDGPartner:
    row = db.scalar(
        select(SDGPartner)
        .options(selectinload(SDGPartner.collaborations).selectinload(SDGCollaboration.partner))
        .where(SDGPartner.id == partner_id)
    )
    assert row is not None
    return row


def _reload_collaboration(db: Session, collab_id: int) -> SDGCollaboration:
    row = db.scalar(
        select(SDGCollaboration)
        .options(selectinload(SDGCollaboration.partner))
        .where(SDGCollaboration.id == collab_id)
    )
    assert row is not None
    return row


def list_sdg_partners(
    db: Session,
    *,
    q: str | None = None,
    sector: str | None = None,
    sdg_focus_area: str | None = None,
    country: str | None = None,
    verification_status: str | None = None,
    include_samples: bool = True,
    limit: int = 24,
    offset: int = 0,
) -> SDGPartnerListResponse:
    """Search, filter, and paginate SDG 17 partner profiles with directory facets."""
    normalized_sector = _validate_enum_filter(sector, SDG_SECTORS, "sector")
    normalized_focus = _validate_enum_filter(sdg_focus_area, SDG_FOCUS_AREAS, "sdg_focus_area")
    normalized_verification = _validate_enum_filter(
        verification_status, SDG_VERIFICATION_STATUSES, "verification_status"
    )

    stmt = select(SDGPartner)

    trimmed_q = q.strip() if q else ""
    if trimmed_q:
        like_pattern = _escape_like_pattern(trimmed_q)
        stmt = stmt.where(
            or_(
                SDGPartner.organization_name.ilike(like_pattern, escape="\\"),
                SDGPartner.description.ilike(like_pattern, escape="\\"),
                SDGPartner.city.ilike(like_pattern, escape="\\"),
                SDGPartner.country.ilike(like_pattern, escape="\\"),
            )
        )

    if normalized_sector is not None:
        stmt = stmt.where(SDGPartner.sector == normalized_sector)

    if normalized_focus is not None:
        stmt = stmt.where(SDGPartner.sdg_focus_area == normalized_focus)

    trimmed_country = country.strip() if country else ""
    if trimmed_country:
        stmt = stmt.where(sa.func.lower(SDGPartner.country) == trimmed_country.lower())

    if normalized_verification is not None:
        stmt = stmt.where(SDGPartner.verification_status == normalized_verification)

    if not include_samples:
        stmt = stmt.where(SDGPartner.is_seed_sample.is_(False))

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)

    paged_stmt = (
        stmt.options(selectinload(SDGPartner.collaborations))
        .order_by(
            SDGPartner.is_seed_sample.asc(),
            SDGPartner.created_at.desc(),
            SDGPartner.id.asc(),
        )
        .limit(limit)
        .offset(offset)
    )
    rows = db.scalars(paged_stmt).all()

    return SDGPartnerListResponse(
        items=[_to_partner_response(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
        available_facets=compute_sdg_facets(db),
    )


def get_sdg_partner_detail(db: Session, partner_id: int) -> SDGPartnerDetailResponse:
    """Return full details and linked collaborations for a single SDG 17 partner."""
    row = db.scalar(
        select(SDGPartner)
        .options(selectinload(SDGPartner.collaborations).selectinload(SDGCollaboration.partner))
        .where(SDGPartner.id == partner_id)
    )
    if row is None:
        raise SDGNotFoundError(f"SDG partner with id={partner_id} was not found.")
    return _to_partner_detail_response(row)


def create_sdg_partner(
    db: Session,
    current_user: User,
    payload: SDGPartnerCreate,
) -> SDGPartnerResponse:
    """Create a partner profile owned by current_user, forcing pending status for non-admins."""
    if current_user.role == "admin" and payload.verification_status is not None:
        resolved_status = payload.verification_status
    else:
        resolved_status = "pending"

    row = SDGPartner(
        owner_user_id=current_user.id,
        organization_name=payload.organization_name,
        sector=payload.sector,
        sdg_focus_area=payload.sdg_focus_area,
        country=payload.country,
        city=payload.city,
        website_url=payload.website_url,
        contact_email=str(payload.contact_email) if payload.contact_email is not None else None,
        description=payload.description,
        verification_status=resolved_status,
        is_seed_sample=False,
    )
    db.add(row)
    db.commit()
    return _to_partner_response(_reload_partner(db, row.id))


def update_sdg_partner(
    db: Session,
    current_user: User,
    partner_id: int,
    payload: SDGPartnerUpdate,
) -> SDGPartnerResponse:
    """Update an SDG 17 partner profile with strict owner-or-admin and status escalation guards."""
    row = db.get(SDGPartner, partner_id)
    if row is None:
        raise SDGNotFoundError(f"SDG partner with id={partner_id} was not found.")

    if current_user.role != "admin" and row.owner_user_id != current_user.id:
        raise SDGOwnershipError(
            f"You do not have permission to update SDG partner id={partner_id}."
        )

    updates = payload.model_dump(exclude_unset=True)
    if current_user.role != "admin":
        # Partners cannot self-verify or escalate verification_status.
        updates.pop("verification_status", None)

    for field_name in (
        "organization_name",
        "sector",
        "sdg_focus_area",
        "country",
        "city",
        "website_url",
        "description",
        "verification_status",
    ):
        if field_name in updates:
            setattr(row, field_name, updates[field_name])

    if "contact_email" in updates:
        email_val = updates["contact_email"]
        row.contact_email = str(email_val) if email_val is not None else None

    db.commit()
    return _to_partner_response(_reload_partner(db, row.id))


def delete_sdg_partner(db: Session, current_user: User, partner_id: int) -> None:
    """Delete an SDG 17 partner profile owned by current_user or an admin."""
    row = db.get(SDGPartner, partner_id)
    if row is None:
        raise SDGNotFoundError(f"SDG partner with id={partner_id} was not found.")

    if current_user.role != "admin" and row.owner_user_id != current_user.id:
        raise SDGOwnershipError(
            f"You do not have permission to delete SDG partner id={partner_id}."
        )

    db.delete(row)
    db.commit()


def list_sdg_collaborations(
    db: Session,
    *,
    q: str | None = None,
    sector: str | None = None,
    sdg_focus_area: str | None = None,
    collaboration_type: str | None = None,
    status: str | None = None,
    partner_id: int | None = None,
    include_samples: bool = True,
    limit: int = 24,
    offset: int = 0,
) -> SDGCollaborationListResponse:
    """Search, filter, and paginate SDG 17 collaboration initiatives."""
    normalized_sector = _validate_enum_filter(sector, SDG_SECTORS, "sector")
    normalized_focus = _validate_enum_filter(sdg_focus_area, SDG_FOCUS_AREAS, "sdg_focus_area")
    normalized_type = _validate_enum_filter(
        collaboration_type, SDG_COLLAB_TYPES, "collaboration_type"
    )
    normalized_status = _validate_enum_filter(status, SDG_COLLAB_STATUSES, "status")

    stmt = select(SDGCollaboration).outerjoin(
        SDGPartner, SDGCollaboration.partner_id == SDGPartner.id
    )

    trimmed_q = q.strip() if q else ""
    if trimmed_q:
        like_pattern = _escape_like_pattern(trimmed_q)
        stmt = stmt.where(
            or_(
                SDGCollaboration.title.ilike(like_pattern, escape="\\"),
                SDGCollaboration.summary.ilike(like_pattern, escape="\\"),
                SDGCollaboration.region_focus.ilike(like_pattern, escape="\\"),
                SDGPartner.organization_name.ilike(like_pattern, escape="\\"),
            )
        )

    if normalized_sector is not None:
        stmt = stmt.where(SDGCollaboration.sector == normalized_sector)

    if normalized_focus is not None:
        stmt = stmt.where(SDGCollaboration.sdg_focus_area == normalized_focus)

    if normalized_type is not None:
        stmt = stmt.where(SDGCollaboration.collaboration_type == normalized_type)

    if normalized_status is not None:
        stmt = stmt.where(SDGCollaboration.status == normalized_status)

    if partner_id is not None:
        stmt = stmt.where(SDGCollaboration.partner_id == partner_id)

    if not include_samples:
        stmt = stmt.where(SDGCollaboration.is_seed_sample.is_(False))

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)

    paged_stmt = (
        stmt.options(selectinload(SDGCollaboration.partner))
        .order_by(
            SDGCollaboration.is_seed_sample.asc(),
            SDGCollaboration.created_at.desc(),
            SDGCollaboration.id.asc(),
        )
        .limit(limit)
        .offset(offset)
    )
    rows = db.scalars(paged_stmt).all()

    return SDGCollaborationListResponse(
        items=[_to_collaboration_response(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
        available_facets=compute_sdg_facets(db),
    )


def _validate_partner_link_ownership(
    db: Session,
    current_user: User,
    partner_id: int,
) -> SDGPartner:
    """Verify target partner exists and is owned by current_user (unless admin)."""
    partner = db.get(SDGPartner, partner_id)
    if partner is None:
        raise SDGNotFoundError(f"SDG partner with id={partner_id} was not found.")
    if current_user.role != "admin" and partner.owner_user_id != current_user.id:
        raise SDGOwnershipError(
            f"You do not have permission to attach collaborations to SDG partner id={partner_id}."
        )
    return partner


def create_sdg_collaboration(
    db: Session,
    current_user: User,
    payload: SDGCollaborationCreate,
) -> SDGCollaborationResponse:
    """Publish an SDG 17 collaboration initiative while enforcing partner link ownership."""
    if payload.partner_id is not None:
        _validate_partner_link_ownership(db, current_user, payload.partner_id)

    row = SDGCollaboration(
        partner_id=payload.partner_id,
        created_by_user_id=current_user.id,
        title=payload.title,
        summary=payload.summary,
        sector=payload.sector,
        sdg_focus_area=payload.sdg_focus_area,
        collaboration_type=payload.collaboration_type,
        region_focus=payload.region_focus,
        status=payload.status,
        contact_email=str(payload.contact_email) if payload.contact_email is not None else None,
        external_url=payload.external_url,
        is_seed_sample=False,
    )
    db.add(row)
    db.commit()
    return _to_collaboration_response(_reload_collaboration(db, row.id))


def update_sdg_collaboration(
    db: Session,
    current_user: User,
    collab_id: int,
    payload: SDGCollaborationUpdate,
) -> SDGCollaborationResponse:
    """Update an SDG 17 collaboration initiative owned by current_user or an admin."""
    row = db.get(SDGCollaboration, collab_id)
    if row is None:
        raise SDGNotFoundError(f"SDG collaboration with id={collab_id} was not found.")

    if current_user.role != "admin" and row.created_by_user_id != current_user.id:
        raise SDGOwnershipError(
            f"You do not have permission to update SDG collaboration id={collab_id}."
        )

    updates = payload.model_dump(exclude_unset=True)
    if "partner_id" in updates and updates["partner_id"] is not None:
        _validate_partner_link_ownership(db, current_user, int(updates["partner_id"]))

    for field_name in (
        "partner_id",
        "title",
        "summary",
        "sector",
        "sdg_focus_area",
        "collaboration_type",
        "region_focus",
        "status",
        "external_url",
    ):
        if field_name in updates:
            setattr(row, field_name, updates[field_name])

    if "contact_email" in updates:
        email_val = updates["contact_email"]
        row.contact_email = str(email_val) if email_val is not None else None

    db.commit()
    return _to_collaboration_response(_reload_collaboration(db, row.id))


def delete_sdg_collaboration(
    db: Session,
    current_user: User,
    collab_id: int,
) -> None:
    """Delete an SDG 17 collaboration initiative owned by current_user or an admin."""
    row = db.get(SDGCollaboration, collab_id)
    if row is None:
        raise SDGNotFoundError(f"SDG collaboration with id={collab_id} was not found.")

    if current_user.role != "admin" and row.created_by_user_id != current_user.id:
        raise SDGOwnershipError(
            f"You do not have permission to delete SDG collaboration id={collab_id}."
        )

    db.delete(row)
    db.commit()
