"""Role-protected Admin Console REST endpoints (/api/v1/admin/*)."""

from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin import (
    AdminMLActivateUpdate,
    AdminMLEvaluateRequest,
    AdminMLModelListResponse,
    AdminOverviewResponse,
    AdminSDGCollaborationStatusUpdate,
    AdminSDGVerifyUpdate,
    AdminStationCreate,
    AdminStationUpdate,
    AdminUserListResponse,
    AdminUserUpdate,
    AdminVehicleCreate,
    AdminVehicleUpdate,
    ReportResponse,
    ReportReviewUpdate,
)
from app.schemas.auth import UserResponse
from app.schemas.predict import MLModelResponse
from app.schemas.sdg import SDGCollaborationResponse, SDGPartnerResponse
from app.schemas.station import ChargingStationResponse
from app.schemas.vehicle import VehicleDetailResponse
from app.services.admin_service import (
    AdminNotFoundError,
    AdminValidationError,
    admin_create_station,
    admin_create_vehicle,
    admin_delete_sdg_collaboration,
    admin_delete_station,
    admin_delete_vehicle,
    admin_evaluate_real_ved_model,
    admin_list_ml_models,
    admin_list_reports,
    admin_list_sdg_collaborations,
    admin_list_sdg_partners,
    admin_list_users,
    admin_review_report,
    admin_set_ml_model_active,
    admin_update_sdg_collaboration,
    admin_update_station,
    admin_update_user,
    admin_update_vehicle,
    admin_verify_sdg_partner,
    get_admin_overview,
)

router = APIRouter(dependencies=[Depends(require_roles("admin"))])


@contextmanager
def _translate_admin_errors() -> Iterator[None]:
    """Translate admin lookup and domain-integrity exceptions into 404/422 HTTP errors."""
    try:
        yield
    except AdminNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except AdminValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


@router.get(
    "/overview",
    response_model=AdminOverviewResponse,
    summary="Get platform governance counts and provenance distribution",
)
def get_overview(db: Session = Depends(get_db)) -> AdminOverviewResponse:
    """Return platform-wide admin overview counts across all core tables."""
    return get_admin_overview(db)


@router.post(
    "/vehicles",
    response_model=VehicleDetailResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an EV catalog entry with optional per-spec provenance",
)
def create_vehicle(
    payload: AdminVehicleCreate,
    db: Session = Depends(get_db),
) -> VehicleDetailResponse:
    """Create a new EV while keeping missing technical specs explicitly null."""
    with _translate_admin_errors():
        return admin_create_vehicle(db, payload)


@router.patch(
    "/vehicles/{vehicle_id}",
    response_model=VehicleDetailResponse,
    summary="Update an EV catalog entry and upsert per-spec provenance",
)
def update_vehicle(
    vehicle_id: int,
    payload: AdminVehicleUpdate,
    db: Session = Depends(get_db),
) -> VehicleDetailResponse:
    """Update EV specifications and/or provenance records without fabricating nulls."""
    with _translate_admin_errors():
        return admin_update_vehicle(db, vehicle_id, payload)


@router.delete(
    "/vehicles/{vehicle_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete an EV catalog entry",
)
def delete_vehicle(
    vehicle_id: int,
    db: Session = Depends(get_db),
) -> Response:
    """Remove an EV catalog entry by ID."""
    with _translate_admin_errors():
        admin_delete_vehicle(db, vehicle_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/stations",
    response_model=ChargingStationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an India charging station enforcing static-vs-live honesty",
)
def create_station(
    payload: AdminStationCreate,
    db: Session = Depends(get_db),
) -> ChargingStationResponse:
    """Create a charging station; blocks fake live availability when is_live_verified=false."""
    with _translate_admin_errors():
        return admin_create_station(db, payload)


@router.patch(
    "/stations/{station_id}",
    response_model=ChargingStationResponse,
    summary="Update a charging station and sync its connectors",
)
def update_station(
    station_id: int,
    payload: AdminStationUpdate,
    db: Session = Depends(get_db),
) -> ChargingStationResponse:
    """Update a charging station while preserving static-vs-live separation."""
    with _translate_admin_errors():
        return admin_update_station(db, station_id, payload)


@router.delete(
    "/stations/{station_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete a charging station",
)
def delete_station(
    station_id: int,
    db: Session = Depends(get_db),
) -> Response:
    """Remove a charging station entry by ID."""
    with _translate_admin_errors():
        admin_delete_station(db, station_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/users",
    response_model=AdminUserListResponse,
    summary="List platform user accounts excluding credentials",
)
def list_users(
    q: str | None = Query(default=None, description="Search by email or full name"),
    role: str | None = Query(default=None, description="Filter by role (user, partner, admin)"),
    is_active: bool | None = Query(default=None, description="Filter by active status"),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> AdminUserListResponse:
    """List users for governance without exposing password_hash."""
    with _translate_admin_errors():
        return admin_list_users(
            db,
            q=q,
            role=role,
            is_active=is_active,
            limit=limit,
            offset=offset,
        )


@router.patch(
    "/users/{user_id}",
    response_model=UserResponse,
    summary="Update a user's role or active status (self-lockout protected)",
)
def update_user(
    user_id: int,
    payload: AdminUserUpdate,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Update role or is_active on a user account while blocking admin self-demotion/deactivation."""
    with _translate_admin_errors():
        return admin_update_user(db, admin_user, user_id, payload)


@router.get(
    "/sdg/partners",
    response_model=list[SDGPartnerResponse],
    summary="List SDG 17 partner profiles for admin verification",
)
def list_sdg_partners(
    verification_status: str | None = Query(
        default=None,
        description="Filter by verification status (pending, verified, rejected)",
    ),
    q: str | None = Query(default=None, description="Search by organization name, city, or country"),
    db: Session = Depends(get_db),
) -> list[SDGPartnerResponse]:
    """List SDG 17 partner profiles prioritizing pending moderation entries."""
    with _translate_admin_errors():
        return admin_list_sdg_partners(db, verification_status=verification_status, q=q)


@router.patch(
    "/sdg/partners/{partner_id}/verify",
    response_model=SDGPartnerResponse,
    summary="Verify or reject an SDG 17 partner organization",
)
def verify_sdg_partner(
    partner_id: int,
    payload: AdminSDGVerifyUpdate,
    db: Session = Depends(get_db),
) -> SDGPartnerResponse:
    """Moderate an SDG 17 partner profile's verification_status."""
    with _translate_admin_errors():
        return admin_verify_sdg_partner(db, partner_id, payload)


@router.get(
    "/sdg/collaborations",
    response_model=list[SDGCollaborationResponse],
    summary="List SDG 17 collaborations for admin moderation",
)
def list_sdg_collaborations(
    status_filter: str | None = Query(
        default=None,
        alias="status",
        description="Filter by status (open, in_progress, closed)",
    ),
    q: str | None = Query(default=None, description="Search collaborations"),
    db: Session = Depends(get_db),
) -> list[SDGCollaborationResponse]:
    """List SDG 17 collaboration requests/initiatives for admin moderation."""
    with _translate_admin_errors():
        return admin_list_sdg_collaborations(db, status_filter=status_filter, q=q)


@router.patch(
    "/sdg/collaborations/{collab_id}",
    response_model=SDGCollaborationResponse,
    summary="Update SDG 17 collaboration status",
)
def update_sdg_collaboration(
    collab_id: int,
    payload: AdminSDGCollaborationStatusUpdate,
    db: Session = Depends(get_db),
) -> SDGCollaborationResponse:
    """Update an SDG 17 collaboration status ('open', 'in_progress', 'closed')."""
    with _translate_admin_errors():
        return admin_update_sdg_collaboration(db, collab_id, payload)


@router.delete(
    "/sdg/collaborations/{collab_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an SDG 17 collaboration initiative",
)
def delete_sdg_collaboration(
    collab_id: int,
    db: Session = Depends(get_db),
) -> Response:
    """Delete an SDG 17 collaboration initiative."""
    with _translate_admin_errors():
        admin_delete_sdg_collaboration(db, collab_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/reports",
    response_model=list[ReportResponse],
    summary="List community correction reports for moderation",
)
def list_reports(
    status_filter: str | None = Query(
        default=None,
        alias="status",
        description="Filter by report status (open, under_review, resolved, rejected)",
    ),
    target_type: str | None = Query(
        default=None,
        description="Filter by target_type (vehicle, station, route)",
    ),
    db: Session = Depends(get_db),
) -> list[ReportResponse]:
    """List community data-correction reports ordered with open reports first."""
    with _translate_admin_errors():
        return admin_list_reports(db, status=status_filter, target_type=target_type)


@router.patch(
    "/reports/{report_id}",
    response_model=ReportResponse,
    summary="Moderate and update status/notes on a community correction report",
)
def review_report(
    report_id: int,
    payload: ReportReviewUpdate,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
) -> ReportResponse:
    """Update a report's status and admin_notes, recording reviewer ID and timestamp."""
    with _translate_admin_errors():
        return admin_review_report(db, admin_user, report_id, payload)


@router.get(
    "/ml-models",
    response_model=AdminMLModelListResponse,
    summary="Inspect empirical ML model registry and real-world validation metrics",
)
def list_ml_models(db: Session = Depends(get_db)) -> AdminMLModelListResponse:
    """List all registered ML models with dataset provenance, metrics, and honesty policy."""
    return admin_list_ml_models(db)


@router.patch(
    "/ml-models/{model_id}/activate",
    response_model=MLModelResponse,
    summary="Activate or deactivate a registered authentic ML model",
)
def set_ml_model_active(
    model_id: int,
    payload: AdminMLActivateUpdate,
    db: Session = Depends(get_db),
) -> MLModelResponse:
    """Toggle MLModel active flag while blocking synthetic_test_fixture activation."""
    with _translate_admin_errors():
        return admin_set_ml_model_active(db, model_id, payload.is_active)


@router.post(
    "/ml-models/evaluate",
    response_model=MLModelResponse,
    summary="Train and evaluate an empirical ML model from local authentic gsoh/VED files",
)
def evaluate_ml_model(
    payload: AdminMLEvaluateRequest,
    db: Session = Depends(get_db),
) -> MLModelResponse:
    """Run real-data gsoh/VED training and held-out evaluation without ever fabricating metrics."""
    with _translate_admin_errors():
        return admin_evaluate_real_ved_model(db, payload)
