"""Pydantic v2 request and response schemas for decoupled EV smart route planning."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.geojson import Coordinate, GeoJsonLineString
from app.schemas.predict import (
    BatteryCapacitySource,
    EnergyFactorBreakdown,
    RoadCondition,
    SpecAssumption,
)
from app.schemas.station import ChargingStopRecommendation
from app.schemas.vehicle import VehicleCategory

RouteStrategy = Literal["shortest", "fastest", "energy_efficient", "balanced"]
RoutingProviderName = Literal["osrm", "openrouteservice"]

__all__ = [
    "Coordinate",
    "ElevationPoint",
    "GeoJsonLineString",
    "RouteOption",
    "RoutePlanRequest",
    "RoutePlanResponse",
    "RouteStrategy",
    "RoutingProviderName",
]


class ElevationPoint(BaseModel):
    """Cumulative route distance and terrain elevation sample."""

    distance_km: float = Field(ge=0.0)
    elevation_m: float


class RoutePlanRequest(BaseModel):
    """Request payload for multi-strategy EV route comparison and telemetry estimation."""

    origin: Coordinate
    destination: Coordinate
    waypoints: list[Coordinate] = Field(default_factory=list, max_length=8)
    vehicle_id: int = Field(gt=0)
    provider: RoutingProviderName = "osrm"
    strategies: list[RouteStrategy] = Field(
        default_factory=lambda: ["shortest", "fastest", "energy_efficient", "balanced"],
        min_length=1,
        max_length=4,
    )
    starting_soc_percent: float = Field(default=80.0, gt=0.0, le=100.0)
    low_battery_threshold_percent: float = Field(default=20.0, ge=5.0, le=50.0)
    road_condition: RoadCondition = "dry"
    ambient_temp_c: float = Field(default=25.0, ge=-40.0, le=60.0)
    payload_kg: float = Field(default=0.0, ge=0.0, le=50000.0)
    ac_hvac_enabled: bool = True
    usable_battery_override_kwh: float | None = Field(default=None, gt=0.0, le=2000.0)
    corridor_radius_km: float = Field(default=15.0, gt=0.0, le=50.0)
    include_charging_stops: bool = True

    @field_validator("strategies")
    @classmethod
    def _deduplicate_strategies(cls, value: list[RouteStrategy]) -> list[RouteStrategy]:
        deduped = list(dict.fromkeys(value))
        if not deduped:
            raise ValueError("At least one routing strategy must be requested.")
        return deduped


class RouteOption(BaseModel):
    """Single evaluated route option for a requested routing strategy."""

    strategy: RouteStrategy
    is_recommended: bool
    shares_geometry_with: RouteStrategy | None = None
    strategy_note: str | None = None
    provider: RoutingProviderName
    geometry: GeoJsonLineString
    distance_km: float
    duration_min: float
    average_speed_kmh: float
    elevation_available: bool
    elevation_gain_m: float | None = None
    elevation_loss_m: float | None = None
    elevation_profile: list[ElevationPoint] | None = None
    elevation_disclosure: str | None = None
    predicted_kwh: float
    wh_per_km: float
    calculation_method: Literal["physics"] = "physics"
    provenance_label: str = "estimated — physics_model"
    factor_breakdown: EnergyFactorBreakdown
    starting_soc_percent: float
    usable_battery_kwh_used: float | None
    battery_capacity_source: BatteryCapacitySource
    battery_consumed_percent: float | None
    remaining_soc_percent: float | None
    remaining_range_km: float | None
    low_battery_warning: bool
    insufficient_battery: bool
    charging_stop_needed: bool = False
    charging_stops: list[ChargingStopRecommendation] = Field(default_factory=list)
    corridor_station_count: int = Field(default=0, ge=0)
    charging_warnings: list[str] = Field(default_factory=list)
    warnings: list[str]
    assumptions_used: list[SpecAssumption]
    limitations_notice: str
    attribution: str


class RoutePlanResponse(BaseModel):
    """Multi-strategy EV route comparison response with attribution and caching metadata."""

    vehicle_id: int
    vehicle_label: str
    vehicle_category: VehicleCategory
    provider: RoutingProviderName
    cached: bool
    routes: list[RouteOption]
    recommended_strategy: RouteStrategy
    attribution: str
    api_policy_notice: str
