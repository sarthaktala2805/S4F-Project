"""Pydantic v2 schemas for cached India Nominatim geocoding responses."""

from pydantic import BaseModel, Field

__all__ = [
    "GeocodeResponse",
    "GeocodeResult",
]


class GeocodeResult(BaseModel):
    """Normalized location candidate returned by India Nominatim geocoding."""

    place_id: str
    display_name: str
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    location_type: str | None = None
    city: str | None = None
    state: str | None = None
    country: str | None = None


class GeocodeResponse(BaseModel):
    """Cached India geocoding response with mandatory OpenStreetMap attribution."""

    query: str
    countrycodes: str
    results: list[GeocodeResult]
    cached: bool
    attribution: str = "© OpenStreetMap contributors (Nominatim)"
