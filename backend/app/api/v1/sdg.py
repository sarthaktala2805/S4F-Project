"""SDG 17 Collaboration Hub REST endpoints (/api/v1/sdg/*)."""

from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.db.session import get_db
from app.models.user import User
from app.schemas.sdg import (
    SDGCollaborationCreate,
    SDGCollaborationListResponse,
    SDGCollaborationResponse,
    SDGCollaborationUpdate,
    SDGPartnerCreate,
    SDGPartnerDetailResponse,
    SDGPartnerListResponse,
    SDGPartnerResponse,
    SDGPartnerUpdate,
)
from app.services.sdg_service import (
    SDGNotFoundError,
    SDGOwnershipError,
    SDGValidationError,
    create_sdg_collaboration,
    create_sdg_partner,
    delete_sdg_collaboration,
    delete_sdg_partner,
    get_sdg_partner_detail,
    list_sdg_collaborations,
    list_sdg_partners,
    update_sdg_collaboration,
    update_sdg_partner,
)

router = APIRouter()


@contextmanager
def _translate_sdg_errors() -> Iterator[None]:
    """Translate domain lookup, ownership, and validation exceptions into HTTP errors."""
    try:
        yield
    except SDGNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except SDGOwnershipError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except SDGValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


@router.get(
    "/partners",
    response_model=SDGPartnerListResponse,
    summary="Search and filter the SDG 17 partner directory",
)
def get_sdg_partners(
    q: str | None = Query(
        default=None,
        description="Case-insensitive keyword search across organization name, description, city, and country",
    ),
    sector: str | None = Query(
        default=None,
        description="Filter by partner sector",
    ),
    sdg_focus_area: str | None = Query(
        default=None,
        description="Filter by SDG 17 focus area",
    ),
    country: str | None = Query(
        default=None,
        description="Case-insensitive exact filter by partner country",
    ),
    verification_status: str | None = Query(
        default=None,
        description="Filter by verification status (pending, verified, rejected)",
    ),
    include_samples: bool = Query(
        default=True,
        description="Include curated VoltPath sample partner templates (is_seed_sample=true)",
    ),
    limit: int = Query(default=24, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> SDGPartnerListResponse:
    """Publicly list and filter SDG 17 partner organizations."""
    with _translate_sdg_errors():
        return list_sdg_partners(
            db,
            q=q,
            sector=sector,
            sdg_focus_area=sdg_focus_area,
            country=country,
            verification_status=verification_status,
            include_samples=include_samples,
            limit=limit,
            offset=offset,
        )


@router.get(
    "/partners/{partner_id}",
    response_model=SDGPartnerDetailResponse,
    summary="Get detailed SDG 17 partner profile and linked initiatives",
)
def get_sdg_partner(
    partner_id: int,
    db: Session = Depends(get_db),
) -> SDGPartnerDetailResponse:
    """Publicly retrieve a single SDG 17 partner profile with its collaboration posts."""
    with _translate_sdg_errors():
        return get_sdg_partner_detail(db, partner_id)


@router.post(
    "/partners",
    response_model=SDGPartnerResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit an organization profile to the SDG 17 Hub (partner or admin)",
)
def post_sdg_partner(
    payload: SDGPartnerCreate,
    current_user: User = Depends(require_roles("partner", "admin")),
    db: Session = Depends(get_db),
) -> SDGPartnerResponse:
    """Create an SDG 17 partner organization (non-admins are forced to pending verification)."""
    return create_sdg_partner(db, current_user, payload)


@router.patch(
    "/partners/{partner_id}",
    response_model=SDGPartnerResponse,
    summary="Update an owned SDG 17 partner profile (owner or admin)",
)
def patch_sdg_partner(
    partner_id: int,
    payload: SDGPartnerUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SDGPartnerResponse:
    """Update an SDG 17 partner profile; non-admins cannot modify verification status."""
    with _translate_sdg_errors():
        return update_sdg_partner(db, current_user, partner_id, payload)


@router.delete(
    "/partners/{partner_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete an owned SDG 17 partner profile (owner or admin)",
)
def remove_sdg_partner(
    partner_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an SDG 17 partner profile owned by current_user or an admin."""
    with _translate_sdg_errors():
        delete_sdg_partner(db, current_user, partner_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/collaborations",
    response_model=SDGCollaborationListResponse,
    summary="Search and filter SDG 17 collaboration initiatives",
)
def get_sdg_collaborations(
    q: str | None = Query(
        default=None,
        description="Case-insensitive keyword search across title, summary, region, and partner name",
    ),
    sector: str | None = Query(
        default=None,
        description="Filter by sector",
    ),
    sdg_focus_area: str | None = Query(
        default=None,
        description="Filter by SDG 17 focus area",
    ),
    collaboration_type: str | None = Query(
        default=None,
        description="Filter by collaboration type",
    ),
    status_filter: str | None = Query(
        default=None,
        alias="status",
        description="Filter by initiative status (open, in_progress, closed)",
    ),
    partner_id: int | None = Query(
        default=None,
        gt=0,
        description="Filter to initiatives linked to a specific partner ID",
    ),
    include_samples: bool = Query(
        default=True,
        description="Include curated VoltPath sample initiatives (is_seed_sample=true)",
    ),
    limit: int = Query(default=24, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> SDGCollaborationListResponse:
    """Publicly list and filter SDG 17 collaboration initiatives."""
    with _translate_sdg_errors():
        return list_sdg_collaborations(
            db,
            q=q,
            sector=sector,
            sdg_focus_area=sdg_focus_area,
            collaboration_type=collaboration_type,
            status=status_filter,
            partner_id=partner_id,
            include_samples=include_samples,
            limit=limit,
            offset=offset,
        )


@router.post(
    "/collaborations",
    response_model=SDGCollaborationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Publish a new SDG 17 collaboration initiative or request",
)
def post_sdg_collaboration(
    payload: SDGCollaborationCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SDGCollaborationResponse:
    """Allow authenticated users, partners, and admins to publish initiatives (partner links require ownership)."""
    with _translate_sdg_errors():
        return create_sdg_collaboration(db, current_user, payload)


@router.patch(
    "/collaborations/{collab_id}",
    response_model=SDGCollaborationResponse,
    summary="Update an owned SDG 17 collaboration initiative (creator or admin)",
)
def patch_sdg_collaboration(
    collab_id: int,
    payload: SDGCollaborationUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SDGCollaborationResponse:
    """Update an SDG 17 collaboration initiative owned by current_user or an admin."""
    with _translate_sdg_errors():
        return update_sdg_collaboration(db, current_user, collab_id, payload)


@router.delete(
    "/collaborations/{collab_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete an owned SDG 17 collaboration initiative (creator or admin)",
)
def remove_sdg_collaboration(
    collab_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an SDG 17 collaboration initiative owned by current_user or an admin."""
    with _translate_sdg_errors():
        delete_sdg_collaboration(db, current_user, collab_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
