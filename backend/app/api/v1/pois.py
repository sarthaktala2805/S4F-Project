"""Cached OpenStreetMap Overpass POI discovery endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.config import Settings, get_settings
from app.schemas.poi import POIListResponse
from app.services import poi_service
from app.services.poi_service import POIUpstreamError, POIValidationError

router = APIRouter()


@router.get(
    "",
    response_model=POIListResponse,
    summary="Fetch OpenStreetMap POIs inside a viewport bounding box",
)
def list_pois_in_bbox(
    bbox: str = Query(
        ...,
        description="Bounding box 'min_lon,min_lat,max_lon,max_lat'",
    ),
    categories: str | None = Query(
        default=None,
        description="Comma-separated POI categories (e.g. hospital,fuel,railway)",
    ),
    limit: int = Query(default=120, ge=1, le=250),
    app_settings: Settings = Depends(get_settings),
) -> POIListResponse:
    """Return cached OSM POIs for the requested viewport and categories."""
    cat_list = (
        [item.strip() for item in categories.split(",") if item.strip()]
        if categories
        else None
    )
    try:
        return poi_service.fetch_pois_in_bbox(
            bbox=bbox,
            categories=cat_list,
            limit=limit,
            settings=app_settings,
        )
    except POIValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except POIUpstreamError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
