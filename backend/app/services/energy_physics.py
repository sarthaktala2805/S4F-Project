"""Deterministic longitudinal vehicle dynamics energy calculator for VoltPath."""

from dataclasses import dataclass
import math

from app.models.vehicle import Vehicle
from app.schemas.predict import (
    EnergyFactorBreakdown,
    PhysicsPredictRequest,
    PhysicsPredictResponse,
    RoadCondition,
    SpecAssumption,
)


@dataclass(frozen=True)
class CategoryPhysicsBaseline:
    """Category-level engineering fallback parameters when EV catalog specs are null."""

    curb_weight_kg: float
    drag_coefficient: float
    frontal_area_m2: float
    base_crr: float
    drivetrain_efficiency: float
    regen_efficiency: float
    base_aux_kw: float
    hvac_kw: float
    supports_cabin_hvac: bool


CATEGORY_PHYSICS_BASELINES: dict[str, CategoryPhysicsBaseline] = {
    "car": CategoryPhysicsBaseline(
        curb_weight_kg=1650.0,
        drag_coefficient=0.28,
        frontal_area_m2=2.35,
        base_crr=0.011,
        drivetrain_efficiency=0.88,
        regen_efficiency=0.65,
        base_aux_kw=0.35,
        hvac_kw=1.50,
        supports_cabin_hvac=True,
    ),
    "two_wheeler": CategoryPhysicsBaseline(
        curb_weight_kg=115.0,
        drag_coefficient=0.65,
        frontal_area_m2=0.68,
        base_crr=0.015,
        drivetrain_efficiency=0.84,
        regen_efficiency=0.35,
        base_aux_kw=0.06,
        hvac_kw=0.0,
        supports_cabin_hvac=False,
    ),
    "three_wheeler": CategoryPhysicsBaseline(
        curb_weight_kg=420.0,
        drag_coefficient=0.58,
        frontal_area_m2=1.65,
        base_crr=0.018,
        drivetrain_efficiency=0.82,
        regen_efficiency=0.40,
        base_aux_kw=0.12,
        hvac_kw=0.0,
        supports_cabin_hvac=False,
    ),
    "bus": CategoryPhysicsBaseline(
        curb_weight_kg=12500.0,
        drag_coefficient=0.65,
        frontal_area_m2=7.20,
        base_crr=0.0085,
        drivetrain_efficiency=0.89,
        regen_efficiency=0.65,
        base_aux_kw=1.50,
        hvac_kw=9.00,
        supports_cabin_hvac=True,
    ),
    "truck": CategoryPhysicsBaseline(
        curb_weight_kg=9500.0,
        drag_coefficient=0.62,
        frontal_area_m2=7.80,
        base_crr=0.008,
        drivetrain_efficiency=0.89,
        regen_efficiency=0.60,
        base_aux_kw=0.80,
        hvac_kw=2.20,
        supports_cabin_hvac=True,
    ),
    "van": CategoryPhysicsBaseline(
        curb_weight_kg=2600.0,
        drag_coefficient=0.38,
        frontal_area_m2=3.60,
        base_crr=0.011,
        drivetrain_efficiency=0.87,
        regen_efficiency=0.60,
        base_aux_kw=0.45,
        hvac_kw=2.00,
        supports_cabin_hvac=True,
    ),
    "pickup": CategoryPhysicsBaseline(
        curb_weight_kg=2800.0,
        drag_coefficient=0.42,
        frontal_area_m2=3.40,
        base_crr=0.012,
        drivetrain_efficiency=0.87,
        regen_efficiency=0.60,
        base_aux_kw=0.45,
        hvac_kw=1.80,
        supports_cabin_hvac=True,
    ),
    "commercial": CategoryPhysicsBaseline(
        curb_weight_kg=1450.0,
        drag_coefficient=0.46,
        frontal_area_m2=2.85,
        base_crr=0.014,
        drivetrain_efficiency=0.85,
        regen_efficiency=0.55,
        base_aux_kw=0.25,
        hvac_kw=1.20,
        supports_cabin_hvac=True,
    ),
}

ROAD_CRR_MULTIPLIERS: dict[RoadCondition, float] = {
    "dry": 1.0,
    "wet": 1.25,
    "rough": 1.75,
    "highway": 1.0,
    "urban": 1.15,
    "hill": 1.25,
}

GRAVITY_M_S2 = 9.81
JOULES_PER_KWH = 3_600_000.0


def build_vehicle_label(vehicle: Vehicle) -> str:
    """Format a human-readable display label from vehicle catalog fields."""
    parts = [vehicle.make, vehicle.model]
    if vehicle.variant:
        parts.append(vehicle.variant)
    if vehicle.model_year is not None:
        parts.append(f"({vehicle.model_year})")
    return " ".join(parts)


def _resolve_spec_with_assumption(
    *,
    field_name: str,
    override_value: float | None,
    db_value: float | None,
    baseline_value: float,
    unit: str | None,
    vehicle_category: str,
    assumptions: list[SpecAssumption],
) -> float:
    """Resolve a vehicle spec via override -> DB value -> category baseline without mutating ORM state."""
    if override_value is not None:
        return override_value
    if db_value is not None:
        return db_value

    assumptions.append(
        SpecAssumption(
            field_name=field_name,
            assumed_value=baseline_value,
            unit=unit,
            basis=(
                f"Category engineering baseline for '{vehicle_category}' used because "
                f"vehicle.{field_name} is unknown/null in catalog."
            ),
        )
    )
    return baseline_value


def _normalize_zero(value: float) -> float:
    """Convert -0.0 to +0.0 for deterministic JSON serialization."""
    return 0.0 if value == 0.0 else value


def calculate_physics_energy(
    vehicle: Vehicle,
    payload: PhysicsPredictRequest,
) -> PhysicsPredictResponse:
    """Compute deterministic longitudinal vehicle dynamics energy consumption for a trip."""
    baseline = CATEGORY_PHYSICS_BASELINES[vehicle.category]
    assumptions: list[SpecAssumption] = []

    curb_weight_kg = _resolve_spec_with_assumption(
        field_name="curb_weight_kg",
        override_value=payload.curb_weight_override_kg,
        db_value=vehicle.curb_weight_kg,
        baseline_value=baseline.curb_weight_kg,
        unit="kg",
        vehicle_category=vehicle.category,
        assumptions=assumptions,
    )
    drag_coefficient = _resolve_spec_with_assumption(
        field_name="drag_coefficient",
        override_value=payload.drag_coefficient_override,
        db_value=vehicle.drag_coefficient,
        baseline_value=baseline.drag_coefficient,
        unit=None,
        vehicle_category=vehicle.category,
        assumptions=assumptions,
    )
    frontal_area_m2 = _resolve_spec_with_assumption(
        field_name="frontal_area_m2",
        override_value=payload.frontal_area_override_m2,
        db_value=vehicle.frontal_area_m2,
        baseline_value=baseline.frontal_area_m2,
        unit="m²",
        vehicle_category=vehicle.category,
        assumptions=assumptions,
    )

    air_density = 101325.0 / (287.058 * (payload.ambient_temp_c + 273.15))
    speed_ms = payload.speed_kmh / 3.6
    distance_m = payload.distance_km * 1000.0
    trip_duration_hours = payload.distance_km / payload.speed_kmh
    total_mass_kg = curb_weight_kg + payload.payload_kg

    crr = baseline.base_crr * ROAD_CRR_MULTIPLIERS[payload.road_condition]
    theta = min(
        math.atan((payload.elevation_gain_m + payload.elevation_loss_m) / distance_m),
        (math.pi / 4.0) - 1e-6,
    )

    e_aero_mech = (
        0.5 * air_density * drag_coefficient * frontal_area_m2 * (speed_ms**2) * distance_m
    ) / JOULES_PER_KWH
    e_roll_mech = (
        crr * total_mass_kg * GRAVITY_M_S2 * math.cos(theta) * distance_m
    ) / JOULES_PER_KWH
    e_climb_mech = (
        total_mass_kg * GRAVITY_M_S2 * payload.elevation_gain_m
    ) / JOULES_PER_KWH
    e_descent_mech = (
        total_mass_kg * GRAVITY_M_S2 * payload.elevation_loss_m
    ) / JOULES_PER_KWH

    # Modest urban stop-and-go traction/auxiliary penalty when road_condition == "urban"
    is_urban = payload.road_condition == "urban"
    effective_eta_drive = baseline.drivetrain_efficiency * (0.96 if is_urban else 1.0)
    effective_base_aux_kw = baseline.base_aux_kw * (1.25 if is_urban else 1.0)

    total_propulsion_mech = e_aero_mech + e_roll_mech + e_climb_mech
    propulsion_elec = total_propulsion_mech / effective_eta_drive
    drivetrain_loss_raw = propulsion_elec - total_propulsion_mech

    regen_recovery_raw = -min(
        baseline.regen_efficiency * e_descent_mech,
        0.85 * propulsion_elec,
    )
    net_traction_elec = max(0.15 * propulsion_elec, propulsion_elec + regen_recovery_raw)

    if payload.ambient_temp_c < 15.0:
        temp_penalty_ratio = min(0.30, 0.008 * (15.0 - payload.ambient_temp_c))
    elif payload.ambient_temp_c > 35.0:
        temp_penalty_ratio = min(0.15, 0.004 * (payload.ambient_temp_c - 35.0))
    else:
        temp_penalty_ratio = 0.0
    ambient_temp_adjustment_raw = net_traction_elec * temp_penalty_ratio

    hvac_load_kw = 0.0
    if payload.ac_hvac_enabled and baseline.supports_cabin_hvac:
        hvac_scale = min(1.2, 0.25 + 0.75 * (abs(payload.ambient_temp_c - 22.0) / 20.0))
        hvac_load_kw = baseline.hvac_kw * hvac_scale
    hvac_aux_raw = (effective_base_aux_kw + hvac_load_kw) * trip_duration_hours

    aero_drag_kwh = _normalize_zero(round(e_aero_mech, 4))
    rolling_resistance_kwh = _normalize_zero(round(e_roll_mech, 4))
    grade_climb_kwh = _normalize_zero(round(e_climb_mech, 4))
    regen_recovery_kwh = _normalize_zero(round(regen_recovery_raw, 4))
    drivetrain_loss_kwh = _normalize_zero(round(drivetrain_loss_raw, 4))
    hvac_aux_kwh = _normalize_zero(round(hvac_aux_raw, 4))
    ambient_temp_adjustment_kwh = _normalize_zero(round(ambient_temp_adjustment_raw, 4))

    breakdown = EnergyFactorBreakdown(
        aero_drag_kwh=aero_drag_kwh,
        rolling_resistance_kwh=rolling_resistance_kwh,
        grade_climb_kwh=grade_climb_kwh,
        regen_recovery_kwh=regen_recovery_kwh,
        drivetrain_loss_kwh=drivetrain_loss_kwh,
        hvac_aux_kwh=hvac_aux_kwh,
        ambient_temp_adjustment_kwh=ambient_temp_adjustment_kwh,
    )

    predicted_kwh = _normalize_zero(
        round(
            breakdown.aero_drag_kwh
            + breakdown.rolling_resistance_kwh
            + breakdown.grade_climb_kwh
            + breakdown.regen_recovery_kwh
            + breakdown.drivetrain_loss_kwh
            + breakdown.hvac_aux_kwh
            + breakdown.ambient_temp_adjustment_kwh,
            4,
        )
    )
    wh_per_km = _normalize_zero(round((predicted_kwh * 1000.0) / payload.distance_km, 2))

    limitations_parts = [
        (
            "Estimated using VoltPath deterministic longitudinal physics model "
            "(estimated — physics_model). Does not represent real-world ML telemetry "
            "or account for driver aggressiveness, wind gusts, traffic stops beyond "
            "road-condition factors, or battery aging."
        )
    ]
    if payload.ac_hvac_enabled and not baseline.supports_cabin_hvac:
        limitations_parts.append(
            f"Category '{vehicle.category}' has no enclosed cabin AC/HVAC system; "
            f"cabin HVAC load was treated as 0.0 kW (base auxiliary load "
            f"{effective_base_aux_kw:.2f} kW still applied)."
        )
    if assumptions:
        assumed_fields = ", ".join(item.field_name for item in assumptions)
        limitations_parts.append(
            f"Category engineering baselines were used for missing vehicle specs: {assumed_fields}."
        )

    return PhysicsPredictResponse(
        vehicle_id=vehicle.id,
        vehicle_label=build_vehicle_label(vehicle),
        vehicle_category=vehicle.category,  # type: ignore[arg-type]
        calculation_method="physics",
        provenance_label="estimated — physics_model",
        predicted_kwh=predicted_kwh,
        wh_per_km=wh_per_km,
        trip_duration_hours=round(trip_duration_hours, 4),
        factor_breakdown=breakdown,
        assumptions_used=assumptions,
        limitations_notice=" ".join(limitations_parts),
    )
