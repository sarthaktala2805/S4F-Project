"""Community data-correction report REST endpoints (/api/v1/reports)."""

from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin import ReportCreate, ReportResponse
from app.services.admin_service import (
    AdminNotFoundError,
    AdminValidationError,
    list_user_reports,
    submit_report,
)

router = APIRouter()


@contextmanager
def _translate_report_errors() -> Iterator[None]:
    """Translate report lookup and validation exceptions into 404/422 HTTP errors."""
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


@router.post(
    "",
    response_model=ReportResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit a community data-correction or provenance report",
)
def create_report(
    payload: ReportCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReportResponse:
    """Allow authenticated users (user, partner, admin) to flag vehicle, station, or route issues."""
    with _translate_report_errors():
        return submit_report(db, current_user, payload)


@router.get(
    "/mine",
    response_model=list[ReportResponse],
    summary="List reports submitted by the authenticated user",
)
def get_my_reports(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ReportResponse]:
    """Return all correction reports submitted by the current user."""
    return list_user_reports(db, current_user.id)
