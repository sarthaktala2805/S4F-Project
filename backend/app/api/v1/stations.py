"""India EV charging station search and along-route stop recommendation endpoints."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.station import (
    AlongRouteStationsRequest,
    AlongRouteStationsResponse,
    StationListResponse,
)
from app.services.station_finder import (
    StationQueryValidationError,
    StationVehicleNotFoundError,
    find_stations_and_stops_along_route,
    search_stations,
)

router = APIRouter()


@router.get(
    "",
    response_model=StationListResponse,
    summary="Search India EV charging stations by keyword, location, bbox, or EV compatibility",
)
def list_stations(
    q: str | None = Query(
        default=None,
        description="Case-insensitive search across station name, operator, city, state, and address",
    ),
    city: str | None = Query(default=None, description="Case-insensitive city filter"),
    state: str | None = Query(default=None, description="Case-insensitive state filter"),
    lat: float | None = Query(
        default=None,
        ge=-90.0,
        le=90.0,
        description="Latitude for proximity search (must be paired with lon)",
    ),
    lon: float | None = Query(
        default=None,
        ge=-180.0,
        le=180.0,
        description="Longitude for proximity search (must be paired with lat)",
    ),
    radius_km: float = Query(
        default=25.0,
        gt=0.0,
        le=500.0,
        description="Search radius in km when lat and lon are supplied",
    ),
    bbox: str | None = Query(
        default=None,
        description="Bounding box filter as 'min_lon,min_lat,max_lon,max_lat'",
    ),
    connector: str | None = Query(
        default=None,
        description="Filter by connector type (supports comma-separated values and common aliases)",
    ),
    vehicle_id: int | None = Query(
        default=None,
        gt=0,
        description="Filter to stations compatible with the specified EV ID",
    ),
    access_type: str | None = Query(
        default=None,
        description="Filter by station access type (e.g., public, semi_public)",
    ),
    min_power_kw: float | None = Query(
        default=None,
        gt=0.0,
        description="Minimum rated connector power in kW",
    ),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> StationListResponse:
    """Return static India charging stations strictly separated from live availability."""
    try:
        return search_stations(
            db,
            q=q,
            city=city,
            state=state,
            lat=lat,
            lon=lon,
            radius_km=radius_km,
            bbox=bbox,
            connector=connector,
            vehicle_id=vehicle_id,
            access_type=access_type,
            min_power_kw=min_power_kw,
            limit=limit,
            offset=offset,
        )
    except StationVehicleNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except StationQueryValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


@router.post(
    "/along-route",
    response_model=AlongRouteStationsResponse,
    summary="Find corridor charging stations and recommend stops for a route GeoJSON LineString",
)
def along_route_stations(
    payload: AlongRouteStationsRequest,
    db: Session = Depends(get_db),
) -> AlongRouteStationsResponse:
    """Discover compatible corridor stations and plan charging stops when SoC drops below threshold."""
    try:
        return find_stations_and_stops_along_route(db, payload)
    except StationVehicleNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
