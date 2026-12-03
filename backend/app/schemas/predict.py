"""Pydantic v2 request and response schemas for physics energy, empirical ML, and battery/range prediction."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.vehicle import VehicleCategory

RoadCondition = Literal["dry", "wet", "rough", "highway", "urban", "hill"]
CalculationMethod = Literal["physics", "ml_empirical"]
BatteryCapacitySource = Literal[
    "verified_usable_kwh",
    "derived_from_gross_kwh",
    "user_override",
    "unavailable_missing_capacity",
]


class PhysicsPredictRequest(BaseModel):
    """Trip and optional vehicle-spec overrides for deterministic physics energy estimation."""

    vehicle_id: int = Field(gt=0)
    distance_km: float = Field(gt=0, le=5000)
    speed_kmh: float = Field(gt=0, le=250)
    ambient_temp_c: float = Field(default=25.0, ge=-40, le=60)
    road_condition: RoadCondition = "dry"
    elevation_gain_m: float = Field(default=0.0, ge=0, le=15000)
    elevation_loss_m: float = Field(default=0.0, ge=0, le=15000)
    payload_kg: float = Field(default=0.0, ge=0, le=50000)
    ac_hvac_enabled: bool = True

    curb_weight_override_kg: float | None = Field(default=None, gt=0, le=50000)
    drag_coefficient_override: float | None = Field(default=None, gt=0, le=2.0)
    frontal_area_override_m2: float | None = Field(default=None, gt=0, le=20.0)


class RangePredictRequest(PhysicsPredictRequest):
    """Trip, battery SoC, and round-trip parameters for battery/range estimation."""

    starting_soc_percent: float = Field(default=80.0, gt=0, le=100)
    round_trip: bool = False
    low_battery_threshold_percent: float = Field(default=20.0, ge=5, le=50)
    usable_battery_override_kwh: float | None = Field(default=None, gt=0, le=2000)
    prediction_mode: CalculationMethod = "physics"


class MLPredictRequest(PhysicsPredictRequest):
    """Trip and optional vehicle-spec overrides for empirical ML energy estimation."""


class EnergyFactorBreakdown(BaseModel):
    """Decomposed trip energy components in kWh summing to predicted_kwh."""

    aero_drag_kwh: float = Field(ge=0)
    rolling_resistance_kwh: float = Field(ge=0)
    grade_climb_kwh: float = Field(ge=0)
    regen_recovery_kwh: float = Field(le=0)
    drivetrain_loss_kwh: float = Field(ge=0)
    hvac_aux_kwh: float = Field(ge=0)
    ambient_temp_adjustment_kwh: float = Field(ge=0)


class SpecAssumption(BaseModel):
    """Explicit disclosure of an engineering baseline or derived capacity assumption."""

    field_name: str
    assumed_value: float
    unit: str | None = None
    basis: str


class PhysicsPredictResponse(BaseModel):
    """Deterministic physics-based energy prediction response."""

    vehicle_id: int
    vehicle_label: str
    vehicle_category: VehicleCategory
    calculation_method: Literal["physics"] = "physics"
    provenance_label: str = "estimated — physics_model"
    predicted_kwh: float
    wh_per_km: float
    trip_duration_hours: float
    factor_breakdown: EnergyFactorBreakdown
    assumptions_used: list[SpecAssumption]
    limitations_notice: str


class LegEnergySummary(BaseModel):
    """Energy breakdown summary for a single outbound or return trip leg."""

    leg_name: Literal["outbound", "return"]
    distance_km: float
    elevation_gain_m: float
    elevation_loss_m: float
    predicted_kwh: float
    wh_per_km: float
    trip_duration_hours: float
    factor_breakdown: EnergyFactorBreakdown | None = None


class RangePredictResponse(BaseModel):
    """Single-leg or round-trip battery consumption, remaining SoC, and range response."""

    vehicle_id: int
    vehicle_label: str
    vehicle_category: VehicleCategory
    calculation_method: CalculationMethod = "physics"
    provenance_label: str = "estimated — physics_model"
    round_trip: bool
    total_distance_km: float
    predicted_kwh: float
    wh_per_km: float
    legs: list[LegEnergySummary]
    factor_breakdown: EnergyFactorBreakdown | None = None
    fallback_triggered: bool = False
    fallback_reason: str | None = None
    model_version: str | None = None
    starting_soc_percent: float
    usable_battery_kwh_used: float | None
    battery_capacity_source: BatteryCapacitySource
    battery_consumed_percent: float | None
    remaining_soc_percent: float | None
    remaining_range_km: float | None
    low_battery_warning: bool
    insufficient_battery: bool
    warnings: list[str]
    assumptions_used: list[SpecAssumption]
    limitations_notice: str


class MLModelResponse(BaseModel):
    """Public metadata, validation metrics, and disclosures for a registered ML model."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    version: str
    algorithm: str
    training_dataset_name: str
    training_dataset_license: str
    covered_categories: list[str]
    real_validation_metrics: dict[str, Any]
    limitations_disclosure: str
    is_active: bool
    trained_at: datetime


class MLModelListResponse(BaseModel):
    """Registry listing of empirical ML models with active status and coverage disclosure."""

    models: list[MLModelResponse]
    active_model: MLModelResponse | None
    total: int
    disclosure_notice: str


class MLPredictResponse(BaseModel):
    """Empirical ML prediction response with explicit Physics fallback metadata."""

    vehicle_id: int
    vehicle_label: str
    vehicle_category: VehicleCategory
    requested_mode: Literal["ml_empirical"] = "ml_empirical"
    calculation_method: CalculationMethod
    provenance_label: str
    ml_used: bool
    fallback_triggered: bool
    fallback_reason: str | None = None
    predicted_kwh: float
    wh_per_km: float
    trip_duration_hours: float
    model_info: MLModelResponse | None = None
    coverage_disclosure: str
    limitations_notice: str
    physics_factor_breakdown: EnergyFactorBreakdown | None = None
    assumptions_used: list[SpecAssumption]
