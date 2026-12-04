"""Cached India geocoding endpoint powered by Nominatim with strict rate-limit compliance."""

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.config import Settings, get_settings
from app.schemas.geocode import GeocodeResponse
from app.services import geocoding_service
from app.services.geocoding_service import (
    GeocodingUpstreamError,
    GeocodingValidationError,
)

router = APIRouter()


@router.get(
    "",
    response_model=GeocodeResponse,
    summary="Geocode an India location query using cached, rate-limited Nominatim proxy",
)
def geocode_location(
    q: str = Query(
        ...,
        min_length=2,
        max_length=200,
        description="India location search text (minimum 2 non-whitespace characters)",
    ),
    limit: int = Query(
        default=5,
        ge=1,
        le=10,
        description="Maximum number of geocoded candidates to return",
    ),
    countrycodes: str = Query(
        default="in",
        min_length=2,
        max_length=16,
        description="ISO 3166-1alpha2 country filter (defaults to 'in' for India)",
    ),
    app_settings: Settings = Depends(get_settings),
) -> GeocodeResponse:
    """Proxy location search through TTL cache and >=1 req/sec Nominatim rate limiter."""
    clean_query = q.strip()
    if len(clean_query) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Query parameter 'q' must contain at least 2 non-whitespace characters.",
        )

    clean_countrycodes = countrycodes.strip().lower()
    if len(clean_countrycodes) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Query parameter 'countrycodes' must contain at least 2 non-whitespace characters.",
        )

    try:
        return geocoding_service.geocode_india_location(
            clean_query,
            limit=limit,
            countrycodes=clean_countrycodes,
            settings=app_settings,
        )
    except GeocodingValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except GeocodingUpstreamError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc


@router.get(
    "/reverse",
    response_model=GeocodeResponse,
    summary="Reverse-geocode coordinates using cached, rate-limited Nominatim proxy",
)
def reverse_geocode_location(
    lat: float = Query(..., ge=-90.0, le=90.0, description="Latitude in decimal degrees"),
    lon: float = Query(..., ge=-180.0, le=180.0, description="Longitude in decimal degrees"),
    app_settings: Settings = Depends(get_settings),
) -> GeocodeResponse:
    """Proxy reverse geocoding through TTL cache and >=1 req/sec Nominatim rate limiter."""
    try:
        return geocoding_service.reverse_geocode_india_location(
            lat,
            lon,
            settings=app_settings,
        )
    except GeocodingValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except GeocodingUpstreamError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
