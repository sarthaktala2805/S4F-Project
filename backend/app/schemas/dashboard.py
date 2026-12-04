"""Pydantic v2 request and response schemas for the VoltPath User Dashboard."""

from datetime import datetime
import math
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.auth import UserResponse
from app.schemas.geojson import GeoJsonLineString
from app.schemas.predict import CalculationMethod
from app.schemas.routing import RouteStrategy
from app.schemas.vehicle import VehicleCategory


def _require_non_blank(value: str, field_label: str) -> str:
    """Strip surrounding whitespace and reject blank-only strings."""
    stripped = value.strip()
    if not stripped:
        raise ValueError(f"{field_label} must not be blank.")
    return stripped


def _strip_optional_text(value: str | None) -> str | None:
    """Normalize optional strings by stripping whitespace and converting blanks to None."""
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _require_finite_float(value: float | None, field_label: str) -> float | None:
    """Reject NaN/Inf numeric inputs while preserving None for optional fields."""
    if value is None:
        return None
    if not math.isfinite(value):
        raise ValueError(f"{field_label} must be a finite number.")
    return float(value)


class GarageVehicleBrief(BaseModel):
    """Compact EV catalog summary embedded inside UserVehicleResponse."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    make: str
    model: str
    variant: str | None = None
    model_year: int | None = None
    category: VehicleCategory
    battery_capacity_kwh: float | None = None
    usable_battery_kwh: float | None = None
    claimed_range_km: float | None = None
    supported_connectors: list[str] | None = None
    model_3d_category: VehicleCategory
    image_url: str | None = None
    image_source_url: str | None = None
    image_attribution: str | None = None
    image_license: str | None = None

    @field_validator("supported_connectors", mode="before")
    @classmethod
    def _normalize_connectors(cls, value: Any) -> list[str] | None:
        if value is None:
            return None
        if isinstance(value, list):
            return [str(item).strip() for item in value if str(item).strip()]
        if isinstance(value, dict):
            return [str(key).strip() for key in value.keys() if str(key).strip()]
        return None


class UserVehicleCreate(BaseModel):
    """Payload for adding an electric vehicle from the catalog into the user's garage."""

    vehicle_id: int = Field(gt=0)
    nickname: str | None = Field(default=None, max_length=120)
    current_soc_percent: float | None = Field(default=80.0, ge=0.0, le=100.0)
    is_primary: bool = False

    @field_validator("nickname")
    @classmethod
    def _clean_nickname(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("current_soc_percent")
    @classmethod
    def _finite_soc(cls, value: float | None) -> float | None:
        return _require_finite_float(value, "current_soc_percent")


class UserVehicleUpdate(BaseModel):
    """Payload for updating a garage EV's nickname, current SoC, or primary flag."""

    nickname: str | None = Field(default=None, max_length=120)
    current_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    is_primary: bool | None = None

    @field_validator("nickname")
    @classmethod
    def _clean_nickname(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator("current_soc_percent")
    @classmethod
    def _finite_soc(cls, value: float | None) -> float | None:
        return _require_finite_float(value, "current_soc_percent")

    @model_validator(mode="after")
    def _reject_explicit_null_primary(self) -> "UserVehicleUpdate":
        if "is_primary" in self.model_fields_set and self.is_primary is None:
            raise ValueError("is_primary cannot be null.")
        return self


class UserVehicleResponse(BaseModel):
    """Saved garage EV entry with embedded catalog vehicle summary."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    vehicle_id: int
    nickname: str | None
    current_soc_percent: float | None
    is_primary: bool
    created_at: datetime
    vehicle: GarageVehicleBrief


class SavedRouteCreate(BaseModel):
    """Payload for saving a planned EV route with GeoJSON geometry and energy telemetry."""

    vehicle_id: int | None = Field(default=None, gt=0)
    name: str = Field(min_length=1, max_length=160)
    origin_label: str = Field(min_length=1, max_length=255)
    destination_label: str = Field(min_length=1, max_length=255)
    origin_lat: float = Field(ge=-90.0, le=90.0)
    origin_lon: float = Field(ge=-180.0, le=180.0)
    destination_lat: float = Field(ge=-90.0, le=90.0)
    destination_lon: float = Field(ge=-180.0, le=180.0)
    route_geojson: GeoJsonLineString
    strategy: RouteStrategy = "energy_efficient"
    provider: str = Field(default="osrm", min_length=1, max_length=64)
    distance_km: float = Field(gt=0.0)
    duration_min: float = Field(gt=0.0)
    predicted_kwh: float = Field(ge=0.0)
    calculation_method: CalculationMethod = "physics"
    starting_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    estimated_end_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("name", "origin_label", "destination_label", "provider")
    @classmethod
    def _validate_required_text(cls, value: str, info: Any) -> str:
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("notes")
    @classmethod
    def _clean_notes(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator(
        "origin_lat",
        "origin_lon",
        "destination_lat",
        "destination_lon",
        "distance_km",
        "duration_min",
        "predicted_kwh",
        "starting_soc_percent",
        "estimated_end_soc_percent",
    )
    @classmethod
    def _validate_finite_numbers(cls, value: float | None, info: Any) -> float | None:
        return _require_finite_float(value, info.field_name or "value")


class SavedRouteResponse(BaseModel):
    """Persisted user route with validated GeoJSON geometry and optional vehicle label."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    vehicle_id: int | None
    vehicle_label: str | None = None
    name: str
    origin_label: str
    destination_label: str
    origin_lat: float
    origin_lon: float
    destination_lat: float
    destination_lon: float
    route_geojson: GeoJsonLineString
    strategy: RouteStrategy
    provider: str
    distance_km: float
    duration_min: float
    predicted_kwh: float
    calculation_method: CalculationMethod
    starting_soc_percent: float | None
    estimated_end_soc_percent: float | None
    notes: str | None
    created_at: datetime


class JourneyCreate(BaseModel):
    """Payload for logging an EV trip with predicted kWh and optional actual kWh."""

    vehicle_id: int | None = Field(default=None, gt=0)
    saved_route_id: int | None = Field(default=None, gt=0)
    title: str = Field(min_length=1, max_length=160)
    origin_label: str = Field(min_length=1, max_length=255)
    destination_label: str = Field(min_length=1, max_length=255)
    route_geojson: GeoJsonLineString | None = None
    strategy: RouteStrategy | None = None
    distance_km: float = Field(gt=0.0)
    duration_min: float | None = Field(default=None, gt=0.0)
    predicted_kwh: float = Field(ge=0.0)
    actual_kwh: float | None = Field(default=None, ge=0.0)
    calculation_method: CalculationMethod = "physics"
    start_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    end_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    ambient_temp_c: float | None = Field(default=None, ge=-40.0, le=60.0)
    road_condition: str | None = Field(default=None, max_length=64)
    notes: str | None = Field(default=None, max_length=2000)
    traveled_at: datetime | None = None

    @field_validator("title", "origin_label", "destination_label")
    @classmethod
    def _validate_required_text(cls, value: str, info: Any) -> str:
        return _require_non_blank(value, info.field_name or "field")

    @field_validator("road_condition", "notes")
    @classmethod
    def _clean_optional_fields(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator(
        "distance_km",
        "duration_min",
        "predicted_kwh",
        "actual_kwh",
        "start_soc_percent",
        "end_soc_percent",
        "ambient_temp_c",
    )
    @classmethod
    def _validate_finite_numbers(cls, value: float | None, info: Any) -> float | None:
        return _require_finite_float(value, info.field_name or "value")


class JourneyUpdate(BaseModel):
    """Payload for updating logged journey measurements such as actual_kwh or notes."""

    title: str | None = Field(default=None, min_length=1, max_length=160)
    actual_kwh: float | None = Field(default=None, ge=0.0)
    duration_min: float | None = Field(default=None, gt=0.0)
    start_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    end_soc_percent: float | None = Field(default=None, ge=0.0, le=100.0)
    notes: str | None = Field(default=None, max_length=2000)
    traveled_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def _validate_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _require_non_blank(value, "title")

    @field_validator("notes")
    @classmethod
    def _clean_notes(cls, value: str | None) -> str | None:
        return _strip_optional_text(value)

    @field_validator(
        "actual_kwh",
        "duration_min",
        "start_soc_percent",
        "end_soc_percent",
    )
    @classmethod
    def _validate_finite_numbers(cls, value: float | None, info: Any) -> float | None:
        return _require_finite_float(value, info.field_name or "value")

    @model_validator(mode="after")
    def _reject_explicit_null_non_nullable(self) -> "JourneyUpdate":
        if "title" in self.model_fields_set and self.title is None:
            raise ValueError("title cannot be null.")
        if "traveled_at" in self.model_fields_set and self.traveled_at is None:
            raise ValueError("traveled_at cannot be null.")
        return self


class JourneyResponse(BaseModel):
    """Logged journey record with derived predicted/actual Wh/km efficiency metrics."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    vehicle_id: int | None
    saved_route_id: int | None
    vehicle_label: str | None = None
    title: str
    origin_label: str
    destination_label: str
    route_geojson: GeoJsonLineString | None
    strategy: RouteStrategy | None
    distance_km: float
    duration_min: float | None
    predicted_kwh: float
    actual_kwh: float | None
    calculation_method: CalculationMethod
    start_soc_percent: float | None
    end_soc_percent: float | None
    ambient_temp_c: float | None
    road_condition: str | None
    notes: str | None
    traveled_at: datetime
    created_at: datetime
    wh_per_km_predicted: float
    wh_per_km_actual: float | None


class MethodEnergyBreakdown(BaseModel):
    """Personal energy consumption totals grouped by prediction method."""

    calculation_method: CalculationMethod
    journey_count: int = Field(ge=0)
    logged_actual_count: int = Field(ge=0)
    total_distance_km: float = Field(ge=0.0)
    total_predicted_kwh: float = Field(ge=0.0)
    total_actual_kwh: float | None = None
    average_predicted_wh_per_km: float | None = None
    average_actual_wh_per_km: float | None = None


class CategoryEnergyBreakdown(BaseModel):
    """Personal energy consumption totals grouped by vehicle category."""

    vehicle_category: VehicleCategory | Literal["unspecified"]
    journey_count: int = Field(ge=0)
    logged_actual_count: int = Field(ge=0)
    total_distance_km: float = Field(ge=0.0)
    total_predicted_kwh: float = Field(ge=0.0)
    total_actual_kwh: float | None = None
    average_predicted_wh_per_km: float | None = None
    average_actual_wh_per_km: float | None = None


class JourneyAnalyticsPoint(BaseModel):
    """Chronological journey data point for personal energy analytics charts."""

    journey_id: int
    title: str
    traveled_at: datetime
    distance_km: float
    predicted_kwh: float
    actual_kwh: float | None
    wh_per_km_predicted: float
    wh_per_km_actual: float | None
    calculation_method: CalculationMethod
    vehicle_label: str | None = None


class EnergyAnalyticsSummary(BaseModel):
    """Aggregated personal EV trip analytics without fabricated missing actuals."""

    journey_count: int = Field(ge=0)
    logged_actual_count: int = Field(ge=0)
    total_distance_km: float = Field(ge=0.0)
    total_predicted_kwh: float = Field(ge=0.0)
    total_actual_kwh: float | None = None
    average_predicted_wh_per_km: float | None = None
    average_actual_wh_per_km: float | None = None
    prediction_vs_actual_delta_percent: float | None = None
    method_breakdown: list[MethodEnergyBreakdown]
    category_breakdown: list[CategoryEnergyBreakdown]
    recent_journeys_series: list[JourneyAnalyticsPoint]


class DashboardSummaryResponse(BaseModel):
    """Top-level User Dashboard payload combining profile, garage, counts, and analytics."""

    user: UserResponse
    garage_vehicle_count: int = Field(ge=0)
    saved_route_count: int = Field(ge=0)
    journey_count: int = Field(ge=0)
    primary_vehicle: UserVehicleResponse | None = None
    analytics: EnergyAnalyticsSummary
