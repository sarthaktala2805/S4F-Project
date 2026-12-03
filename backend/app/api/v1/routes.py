"""Decoupled EV route planning API endpoints."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models.vehicle import Vehicle
from app.schemas.routing import RoutePlanRequest, RoutePlanResponse
from app.services.routing_providers import (
    NoRouteFoundError,
    RoutingProviderConfigError,
    RoutingUpstreamError,
)
from app.services.routing_service import plan_ev_routes

router = APIRouter()


@router.post(
    "/plan",
    response_model=RoutePlanResponse,
    summary="Plan and compare EV routes across up to 4 strategies",
)
def plan_routes(
    payload: RoutePlanRequest,
    db: Session = Depends(get_db),
    app_settings: Settings = Depends(get_settings),
) -> RoutePlanResponse:
    """Compute decoupled EV route options with physics energy and SoC telemetry."""
    vehicle = db.scalar(select(Vehicle).where(Vehicle.id == payload.vehicle_id))
    if vehicle is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Vehicle with id={payload.vehicle_id} was not found.",
        )

    try:
        return plan_ev_routes(db, vehicle, payload, settings=app_settings)
    except RoutingProviderConfigError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except NoRouteFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except RoutingUpstreamError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
