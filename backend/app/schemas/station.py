"""Pydantic v2 schemas for India EV charging station search and route stop recommendations."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.geojson import GeoJsonLineString

StationProvenanceStatus = Literal["verified", "estimated", "unknown", "unavailable"]
StationAvailabilityStatus = Literal["available", "occupied", "offline", "unknown", "unavailable"]
CompatibilityMatch = Literal["exact", "ac_compatible"]

__all__ = [
    "AlongRouteStationsRequest",
    "AlongRouteStationsResponse",
    "ChargingConnectorResponse",
    "ChargingStationResponse",
    "ChargingStopRecommendation",
    "CompatibilityMatch",
    "StationAvailabilityStatus",
    "StationListResponse",
    "StationProvenanceStatus",
]


class ChargingConnectorResponse(BaseModel):
    """Static charging connector outlet metadata attached to a station."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    connector_type: str
    power_kw: float | None
    count: int | None
    provenance_status: StationProvenanceStatus


class ChargingStationResponse(BaseModel):
    """Charging station response with strict static-vs-live separation and optional spatial context."""

    model_config = ConfigDict(from_attributes=True)

    # Static station metadata
    id: int
    name: str
    operator: str | None
    city: str | None
    state: str | None
    country: str
    latitude: float
    longitude: float
    address: str | None
    access_type: str | None
    static_provenance_status: StationProvenanceStatus
    source_url: str | None
    source_type: str | None
    last_verified_at: datetime | None
    connectors: list[ChargingConnectorResponse]

    # Live availability fields (strictly separated from static metadata)
    availability_status: StationAvailabilityStatus
    is_live_verified: bool
    last_live_check_at: datetime | None
    live_status_disclosure: str

    # Optional spatial & EV compatibility context
    distance_km: float | None = None
    route_progress_km: float | None = None
    compatibility_match: CompatibilityMatch | None = None
    compatible_connectors: list[str] = Field(default_factory=list)


class StationListResponse(BaseModel):
    """Paginated station query response with live-data honesty notice and attributions."""

    items: list[ChargingStationResponse]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
    live_data_policy_notice: str
    attributions: list[str] = Field(default_factory=list)


class AlongRouteStationsRequest(BaseModel):
    """Request payload for corridor station search and SoC-triggered charging stop planning."""

    geometry: GeoJsonLineString
    corridor_radius_km: float = Field(default=15.0, gt=0.0, le=50.0)
    vehicle_id: int | None = Field(default=None, gt=0)
    starting_soc_percent: float = Field(default=80.0, gt=0.0, le=100.0)
    low_battery_threshold_percent: float = Field(default=20.0, ge=5.0, le=50.0)
    predicted_kwh: float | None = Field(default=None, gt=0.0)
    usable_battery_kwh: float | None = Field(default=None, gt=0.0)


class ChargingStopRecommendation(BaseModel):
    """Recommended along-route charging stop when projected SoC hits the safety threshold."""

    station: ChargingStationResponse
    route_progress_km: float = Field(ge=0.0)
    detour_km: float = Field(ge=0.0)
    projected_arrival_soc_percent: float
    recommended_charge_to_soc_percent: float = Field(ge=0.0, le=100.0)
    estimated_charge_time_min: float | None = Field(default=None, ge=0.0)
    charge_time_disclosure: str | None = None
    recommendation_reason: str


class AlongRouteStationsResponse(BaseModel):
    """Corridor charging stations and SoC-based stop recommendations along a route."""

    corridor_stations: list[ChargingStationResponse]
    total_corridor_stations: int = Field(ge=0)
    charging_stop_needed: bool
    charging_stop_recommendations: list[ChargingStopRecommendation]
    corridor_warnings: list[str] = Field(default_factory=list)
    live_data_policy_notice: str
    attributions: list[str] = Field(default_factory=list)
