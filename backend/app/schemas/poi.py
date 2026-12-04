"""Pydantic v2 schemas for cached OpenStreetMap Overpass POI discovery."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

POICategory = Literal[
    "hospital",
    "school",
    "restaurant",
    "hotel",
    "shopping",
    "fuel",
    "parking",
    "railway",
    "bus",
    "airport",
    "police",
    "bank_atm",
    "park_attraction",
]

ALL_POI_CATEGORIES: tuple[POICategory, ...] = (
    "hospital",
    "school",
    "restaurant",
    "hotel",
    "shopping",
    "fuel",
    "parking",
    "railway",
    "bus",
    "airport",
    "police",
    "bank_atm",
    "park_attraction",
)


class POIItem(BaseModel):
    """Normalized OpenStreetMap Point of Interest."""

    id: str
    name: str
    category: POICategory
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    address: str | None = None
    operator: str | None = None
    phone: str | None = None
    website: str | None = None
    opening_hours: str | None = None
    osm_type: str | None = None
    osm_id: int | None = None


class POIListResponse(BaseModel):
    """Response for viewport or category POI queries with honest coverage notes."""

    items: list[POIItem]
    total: int = Field(ge=0)
    cached: bool = False
    zoom_required: bool = False
    notice: str | None = None
    attribution: str = "© OpenStreetMap contributors (Overpass API)"
