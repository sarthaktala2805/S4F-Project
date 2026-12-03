"""Shared GeoJSON and geographic coordinate Pydantic v2 schemas."""

import math
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class Coordinate(BaseModel):
    """WGS84 latitude/longitude coordinate pair."""

    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)

    @field_validator("lat", "lon")
    @classmethod
    def _validate_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Coordinate values must be finite numbers.")
        return float(value)


class GeoJsonLineString(BaseModel):
    """Normalized RFC 7946 GeoJSON LineString geometry in [lon, lat] order."""

    type: Literal["LineString"] = "LineString"
    coordinates: list[list[float]] = Field(min_length=2)

    @field_validator("coordinates")
    @classmethod
    def _validate_coordinates(cls, value: list[list[float]]) -> list[list[float]]:
        normalized: list[list[float]] = []
        for point in value:
            if len(point) < 2:
                raise ValueError("Each GeoJSON LineString vertex must contain [lon, lat].")
            lon = float(point[0])
            lat = float(point[1])
            if not (math.isfinite(lon) and math.isfinite(lat)):
                raise ValueError("GeoJSON LineString coordinates must be finite numbers.")
            if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
                raise ValueError("GeoJSON LineString coordinates must lie within valid WGS84 bounds.")
            normalized.append([lon, lat])
        return normalized
