"""Authenticated User Dashboard REST endpoints (/api/v1/dashboard/*)."""

from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    JourneyCreate,
    JourneyResponse,
    JourneyUpdate,
    SavedRouteCreate,
    SavedRouteResponse,
    UserVehicleCreate,
    UserVehicleResponse,
    UserVehicleUpdate,
)
from app.services.dashboard_service import (
    DashboardNotFoundError,
    DashboardOwnershipError,
    add_user_vehicle,
    build_dashboard_summary,
    create_journey,
    create_saved_route,
    delete_journey,
    delete_saved_route,
    delete_user_vehicle,
    list_journeys,
    list_saved_routes,
    list_user_vehicles,
    update_journey,
    update_user_vehicle,
)

router = APIRouter()


@contextmanager
def _translate_dashboard_errors() -> Iterator[None]:
    """Translate domain lookup/ownership exceptions into 404/403 HTTP errors."""
    try:
        yield
    except DashboardNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except DashboardOwnershipError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc


@router.get(
    "/summary",
    response_model=DashboardSummaryResponse,
    summary="Get authenticated user's dashboard overview and personal energy analytics",
)
def get_dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardSummaryResponse:
    """Return user profile, garage/route/journey counts, primary EV, and energy analytics."""
    return build_dashboard_summary(db, current_user)


@router.get(
    "/vehicles",
    response_model=list[UserVehicleResponse],
    summary="List EVs in the authenticated user's garage",
)
def get_garage_vehicles(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserVehicleResponse]:
    """Return all saved garage EVs owned by the authenticated user."""
    return list_user_vehicles(db, current_user.id)


@router.post(
    "/vehicles",
    response_model=UserVehicleResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Add an EV from the catalog to the user's garage",
)
def create_garage_vehicle(
    payload: UserVehicleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserVehicleResponse:
    """Add a catalog EV to the authenticated user's garage."""
    with _translate_dashboard_errors():
        return add_user_vehicle(db, current_user.id, payload)


@router.patch(
    "/vehicles/{user_vehicle_id}",
    response_model=UserVehicleResponse,
    summary="Update nickname, current SoC, or primary flag for a garage EV",
)
def patch_garage_vehicle(
    user_vehicle_id: int,
    payload: UserVehicleUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserVehicleResponse:
    """Update an owned garage EV entry (403 if owned by another user, 404 if missing)."""
    with _translate_dashboard_errors():
        return update_user_vehicle(db, current_user.id, user_vehicle_id, payload)


@router.delete(
    "/vehicles/{user_vehicle_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Remove an EV from the authenticated user's garage",
)
def remove_garage_vehicle(
    user_vehicle_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an owned garage EV entry (403 if owned by another user, 404 if missing)."""
    with _translate_dashboard_errors():
        delete_user_vehicle(db, current_user.id, user_vehicle_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/routes",
    response_model=list[SavedRouteResponse],
    summary="List saved routes for the authenticated user",
)
def get_saved_routes(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SavedRouteResponse]:
    """Return all saved EV routes owned by the authenticated user."""
    return list_saved_routes(db, current_user.id)


@router.post(
    "/routes",
    response_model=SavedRouteResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Save a planned EV route to the user's dashboard",
)
def post_saved_route(
    payload: SavedRouteCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SavedRouteResponse:
    """Persist a planned EV route with validated GeoJSON geometry."""
    with _translate_dashboard_errors():
        return create_saved_route(db, current_user.id, payload)


@router.delete(
    "/routes/{route_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete a saved route owned by the authenticated user",
)
def remove_saved_route(
    route_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an owned saved route (403 if owned by another user, 404 if missing)."""
    with _translate_dashboard_errors():
        delete_saved_route(db, current_user.id, route_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/journeys",
    response_model=list[JourneyResponse],
    summary="List logged journeys for the authenticated user",
)
def get_journeys(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[JourneyResponse]:
    """Return all logged EV journeys owned by the authenticated user."""
    return list_journeys(db, current_user.id)


@router.post(
    "/journeys",
    response_model=JourneyResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Log an EV journey with predicted kWh and optional actual kWh",
)
def post_journey(
    payload: JourneyCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JourneyResponse:
    """Create a journey log entry for the authenticated user."""
    with _translate_dashboard_errors():
        return create_journey(db, current_user.id, payload)


@router.patch(
    "/journeys/{journey_id}",
    response_model=JourneyResponse,
    summary="Update actual kWh, duration, SoC, or notes on a logged journey",
)
def patch_journey(
    journey_id: int,
    payload: JourneyUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JourneyResponse:
    """Update an owned journey entry (403 if owned by another user, 404 if missing)."""
    with _translate_dashboard_errors():
        return update_journey(db, current_user.id, journey_id, payload)


@router.delete(
    "/journeys/{journey_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete a logged journey owned by the authenticated user",
)
def remove_journey(
    journey_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an owned journey entry (403 if owned by another user, 404 if missing)."""
    with _translate_dashboard_errors():
        delete_journey(db, current_user.id, journey_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
