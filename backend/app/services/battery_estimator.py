"""Single-leg and round-trip Battery, SoC, and driving range estimator for VoltPath."""

from sqlalchemy.orm import Session

from app.models.vehicle import Vehicle
from app.schemas.predict import (
    BatteryCapacitySource,
    CalculationMethod,
    EnergyFactorBreakdown,
    LegEnergySummary,
    MLPredictRequest,
    PhysicsPredictRequest,
    RangePredictRequest,
    RangePredictResponse,
    SpecAssumption,
)
from app.services.energy_physics import (
    CATEGORY_PHYSICS_BASELINES,
    build_vehicle_label,
    calculate_physics_energy,
)
from app.services.ml_predictor import predict_energy_ml

GROSS_TO_USABLE_CONSERVATIVE_FACTOR = 0.92


def _sum_breakdowns(
    first: EnergyFactorBreakdown,
    second: EnergyFactorBreakdown,
) -> EnergyFactorBreakdown:
    """Sum two EnergyFactorBreakdown objects component-by-component to 4 decimal places."""
    return EnergyFactorBreakdown(
        aero_drag_kwh=round(first.aero_drag_kwh + second.aero_drag_kwh, 4),
        rolling_resistance_kwh=round(first.rolling_resistance_kwh + second.rolling_resistance_kwh, 4),
        grade_climb_kwh=round(first.grade_climb_kwh + second.grade_climb_kwh, 4),
        regen_recovery_kwh=round(first.regen_recovery_kwh + second.regen_recovery_kwh, 4),
        drivetrain_loss_kwh=round(first.drivetrain_loss_kwh + second.drivetrain_loss_kwh, 4),
        hvac_aux_kwh=round(first.hvac_aux_kwh + second.hvac_aux_kwh, 4),
        ambient_temp_adjustment_kwh=round(
            first.ambient_temp_adjustment_kwh + second.ambient_temp_adjustment_kwh, 4
        ),
    )


def _resolve_usable_battery(
    vehicle: Vehicle,
    payload: RangePredictRequest,
    vehicle_label: str,
    assumptions: list[SpecAssumption],
    warnings: list[str],
) -> tuple[float | None, BatteryCapacitySource]:
    """Resolve usable battery capacity without fabricating missing capacities."""
    if payload.usable_battery_override_kwh is not None:
        return round(payload.usable_battery_override_kwh, 3), "user_override"

    if vehicle.usable_battery_kwh is not None:
        return round(vehicle.usable_battery_kwh, 3), "verified_usable_kwh"

    if vehicle.battery_capacity_kwh is not None:
        derived_kwh = round(vehicle.battery_capacity_kwh * GROSS_TO_USABLE_CONSERVATIVE_FACTOR, 3)
        assumptions.append(
            SpecAssumption(
                field_name="usable_battery_kwh",
                assumed_value=derived_kwh,
                unit="kWh",
                basis=(
                    f"Conservatively derived as {int(GROSS_TO_USABLE_CONSERVATIVE_FACTOR * 100)}% of "
                    f"catalog gross battery_capacity_kwh ({vehicle.battery_capacity_kwh} kWh) because "
                    "usable_battery_kwh is unknown/null."
                ),
            )
        )
        warnings.append(
            f"Usable battery capacity is undisclosed for {vehicle_label}; conservatively derived as "
            f"{derived_kwh:.2f} kWh (92% of {vehicle.battery_capacity_kwh:.2f} kWh gross)."
        )
        return derived_kwh, "derived_from_gross_kwh"

    warnings.append(
        f"Usable and gross battery capacities are both unknown/null for {vehicle_label}. "
        "SoC consumed, remaining SoC, and remaining range cannot be estimated without fabricating "
        "pack capacity; provide usable_battery_override_kwh to run a custom estimate."
    )
    return None, "unavailable_missing_capacity"


def _sum_breakdown_kwh(breakdown: EnergyFactorBreakdown) -> float:
    """Compute rounded total kWh from an EnergyFactorBreakdown."""
    return round(
        breakdown.aero_drag_kwh
        + breakdown.rolling_resistance_kwh
        + breakdown.grade_climb_kwh
        + breakdown.regen_recovery_kwh
        + breakdown.drivetrain_loss_kwh
        + breakdown.hvac_aux_kwh
        + breakdown.ambient_temp_adjustment_kwh,
        4,
    )


def _build_leg_kwargs(
    payload: RangePredictRequest,
    *,
    elevation_gain_m: float,
    elevation_loss_m: float,
) -> dict[str, object]:
    """Build shared trip & spec override kwargs for outbound or return leg estimation."""
    return {
        "vehicle_id": payload.vehicle_id,
        "distance_km": payload.distance_km,
        "speed_kmh": payload.speed_kmh,
        "ambient_temp_c": payload.ambient_temp_c,
        "road_condition": payload.road_condition,
        "elevation_gain_m": elevation_gain_m,
        "elevation_loss_m": elevation_loss_m,
        "payload_kg": payload.payload_kg,
        "ac_hvac_enabled": payload.ac_hvac_enabled,
        "curb_weight_override_kg": payload.curb_weight_override_kg,
        "drag_coefficient_override": payload.drag_coefficient_override,
        "frontal_area_override_m2": payload.frontal_area_override_m2,
    }


def _estimate_legs_physics(
    vehicle: Vehicle,
    payload: RangePredictRequest,
) -> tuple[
    list[LegEnergySummary],
    float,
    float,
    float,
    EnergyFactorBreakdown,
    list[SpecAssumption],
    str,
]:
    """Run deterministic physics estimation for single-leg or round-trip journeys."""
    outbound_request = PhysicsPredictRequest(
        **_build_leg_kwargs(
            payload,
            elevation_gain_m=payload.elevation_gain_m,
            elevation_loss_m=payload.elevation_loss_m,
        )
    )
    outbound_result = calculate_physics_energy(vehicle, outbound_request)
    outbound_leg = LegEnergySummary(
        leg_name="outbound",
        distance_km=round(payload.distance_km, 4),
        elevation_gain_m=payload.elevation_gain_m,
        elevation_loss_m=payload.elevation_loss_m,
        predicted_kwh=outbound_result.predicted_kwh,
        wh_per_km=outbound_result.wh_per_km,
        trip_duration_hours=outbound_result.trip_duration_hours,
        factor_breakdown=outbound_result.factor_breakdown,
    )
    legs: list[LegEnergySummary] = [outbound_leg]
    assumptions_used = list(outbound_result.assumptions_used)

    if payload.round_trip:
        return_request = PhysicsPredictRequest(
            **_build_leg_kwargs(
                payload,
                elevation_gain_m=payload.elevation_loss_m,
                elevation_loss_m=payload.elevation_gain_m,
            )
        )
        return_result = calculate_physics_energy(vehicle, return_request)
        return_leg = LegEnergySummary(
            leg_name="return",
            distance_km=round(payload.distance_km, 4),
            elevation_gain_m=payload.elevation_loss_m,
            elevation_loss_m=payload.elevation_gain_m,
            predicted_kwh=return_result.predicted_kwh,
            wh_per_km=return_result.wh_per_km,
            trip_duration_hours=return_result.trip_duration_hours,
            factor_breakdown=return_result.factor_breakdown,
        )
        legs.append(return_leg)
        total_distance_km = round(payload.distance_km * 2.0, 4)
        combined_breakdown = _sum_breakdowns(
            outbound_result.factor_breakdown,
            return_result.factor_breakdown,
        )
        predicted_kwh = _sum_breakdown_kwh(combined_breakdown)
        wh_per_km = round((predicted_kwh * 1000.0) / total_distance_km, 2)
    else:
        total_distance_km = round(payload.distance_km, 4)
        combined_breakdown = outbound_result.factor_breakdown
        predicted_kwh = outbound_result.predicted_kwh
        wh_per_km = outbound_result.wh_per_km

    return (
        legs,
        total_distance_km,
        predicted_kwh,
        wh_per_km,
        combined_breakdown,
        assumptions_used,
        outbound_result.limitations_notice,
    )


def estimate_battery_and_range(
    vehicle: Vehicle,
    payload: RangePredictRequest,
    db: Session | None = None,
) -> RangePredictResponse:
    """Estimate energy consumption, battery % consumed, remaining SoC %, and range."""
    calculation_method: CalculationMethod = "physics"
    provenance_label = "estimated — physics_model"
    fallback_triggered = False
    fallback_reason: str | None = None
    model_version: str | None = None
    combined_breakdown: EnergyFactorBreakdown | None = None

    if payload.prediction_mode == "ml_empirical":
        if db is None:
            (
                legs,
                total_distance_km,
                predicted_kwh,
                wh_per_km,
                combined_breakdown,
                assumptions_used,
                base_limitations_notice,
            ) = _estimate_legs_physics(vehicle, payload)
            fallback_triggered = True
            fallback_reason = (
                "Empirical ML requested (prediction_mode='ml_empirical') without a database session "
                "to query ml_models; routed to the Physics-Based Energy Calculator (estimated — physics_model)."
            )
            base_limitations_notice = f"{base_limitations_notice} {fallback_reason}".strip()
        else:
            outbound_ml_req = MLPredictRequest(
                **_build_leg_kwargs(
                    payload,
                    elevation_gain_m=payload.elevation_gain_m,
                    elevation_loss_m=payload.elevation_loss_m,
                )
            )
            outbound_ml = predict_energy_ml(db, vehicle, outbound_ml_req)
            model_version = outbound_ml.model_info.version if outbound_ml.model_info else None

            outbound_leg = LegEnergySummary(
                leg_name="outbound",
                distance_km=round(payload.distance_km, 4),
                elevation_gain_m=payload.elevation_gain_m,
                elevation_loss_m=payload.elevation_loss_m,
                predicted_kwh=outbound_ml.predicted_kwh,
                wh_per_km=outbound_ml.wh_per_km,
                trip_duration_hours=outbound_ml.trip_duration_hours,
                factor_breakdown=None if outbound_ml.ml_used else outbound_ml.physics_factor_breakdown,
            )
            legs = [outbound_leg]
            assumptions_used = list(outbound_ml.assumptions_used)
            base_limitations_notice = outbound_ml.limitations_notice

            if payload.round_trip:
                return_ml_req = MLPredictRequest(
                    **_build_leg_kwargs(
                        payload,
                        elevation_gain_m=payload.elevation_loss_m,
                        elevation_loss_m=payload.elevation_gain_m,
                    )
                )
                return_ml = predict_energy_ml(db, vehicle, return_ml_req)
                total_distance_km = round(payload.distance_km * 2.0, 4)

                if outbound_ml.ml_used and return_ml.ml_used:
                    return_leg = LegEnergySummary(
                        leg_name="return",
                        distance_km=round(payload.distance_km, 4),
                        elevation_gain_m=payload.elevation_loss_m,
                        elevation_loss_m=payload.elevation_gain_m,
                        predicted_kwh=return_ml.predicted_kwh,
                        wh_per_km=return_ml.wh_per_km,
                        trip_duration_hours=return_ml.trip_duration_hours,
                        factor_breakdown=None,
                    )
                    legs.append(return_leg)
                    calculation_method = "ml_empirical"
                    provenance_label = "estimated — ml_model"
                    combined_breakdown = None
                    predicted_kwh = round(outbound_ml.predicted_kwh + return_ml.predicted_kwh, 4)
                    wh_per_km = round((predicted_kwh * 1000.0) / total_distance_km, 2)
                elif (
                    not outbound_ml.ml_used
                    and not return_ml.ml_used
                    and outbound_ml.physics_factor_breakdown is not None
                    and return_ml.physics_factor_breakdown is not None
                ):
                    return_leg = LegEnergySummary(
                        leg_name="return",
                        distance_km=round(payload.distance_km, 4),
                        elevation_gain_m=payload.elevation_loss_m,
                        elevation_loss_m=payload.elevation_gain_m,
                        predicted_kwh=return_ml.predicted_kwh,
                        wh_per_km=return_ml.wh_per_km,
                        trip_duration_hours=return_ml.trip_duration_hours,
                        factor_breakdown=return_ml.physics_factor_breakdown,
                    )
                    legs.append(return_leg)
                    calculation_method = "physics"
                    provenance_label = "estimated — physics_model"
                    fallback_triggered = True
                    fallback_reason = outbound_ml.fallback_reason or return_ml.fallback_reason
                    combined_breakdown = _sum_breakdowns(
                        outbound_ml.physics_factor_breakdown,
                        return_ml.physics_factor_breakdown,
                    )
                    predicted_kwh = _sum_breakdown_kwh(combined_breakdown)
                    wh_per_km = round((predicted_kwh * 1000.0) / total_distance_km, 2)
                else:
                    # Ensure mixed-leg failure falls back symmetrically to physics for both legs.
                    (
                        legs,
                        total_distance_km,
                        predicted_kwh,
                        wh_per_km,
                        combined_breakdown,
                        assumptions_used,
                        phys_notice,
                    ) = _estimate_legs_physics(vehicle, payload)
                    calculation_method = "physics"
                    provenance_label = "estimated — physics_model"
                    fallback_triggered = True
                    fallback_reason = outbound_ml.fallback_reason or return_ml.fallback_reason
                    base_limitations_notice = f"{phys_notice} {fallback_reason or ''}".strip()
            else:
                total_distance_km = round(payload.distance_km, 4)
                predicted_kwh = outbound_ml.predicted_kwh
                wh_per_km = outbound_ml.wh_per_km
                calculation_method = outbound_ml.calculation_method
                provenance_label = outbound_ml.provenance_label
                fallback_triggered = outbound_ml.fallback_triggered
                fallback_reason = outbound_ml.fallback_reason
                combined_breakdown = (
                    None if outbound_ml.ml_used else outbound_ml.physics_factor_breakdown
                )
    else:
        (
            legs,
            total_distance_km,
            predicted_kwh,
            wh_per_km,
            combined_breakdown,
            assumptions_used,
            base_limitations_notice,
        ) = _estimate_legs_physics(vehicle, payload)

    warnings: list[str] = []

    vehicle_label = build_vehicle_label(vehicle)
    if payload.ac_hvac_enabled and not CATEGORY_PHYSICS_BASELINES[vehicle.category].supports_cabin_hvac:
        warnings.append(
            f"Cabin AC/HVAC setting ignored for '{vehicle.category}' because this category has no enclosed cabin HVAC."
        )

    usable_battery_kwh_used, battery_capacity_source = _resolve_usable_battery(
        vehicle=vehicle,
        payload=payload,
        vehicle_label=vehicle_label,
        assumptions=assumptions_used,
        warnings=warnings,
    )

    if usable_battery_kwh_used is None:
        battery_consumed_percent = None
        remaining_soc_percent = None
        remaining_range_km = None
        low_battery_warning = False
        insufficient_battery = False
    else:
        raw_consumed_pct = (predicted_kwh / usable_battery_kwh_used) * 100.0
        raw_remaining_soc_pct = payload.starting_soc_percent - raw_consumed_pct
        insufficient_battery = raw_remaining_soc_pct < 0.0
        clamped_remaining_soc_pct = max(0.0, raw_remaining_soc_pct)
        low_battery_warning = insufficient_battery or (
            clamped_remaining_soc_pct <= payload.low_battery_threshold_percent
        )

        battery_consumed_percent = round(raw_consumed_pct, 2)
        remaining_soc_percent = round(clamped_remaining_soc_pct, 2)

        if predicted_kwh > 0.0:
            remaining_kwh = (clamped_remaining_soc_pct / 100.0) * usable_battery_kwh_used
            kwh_per_km = predicted_kwh / total_distance_km
            remaining_range_km = round(remaining_kwh / kwh_per_km, 2)
        else:
            remaining_range_km = 0.0 if clamped_remaining_soc_pct == 0.0 else None

        if insufficient_battery:
            available_kwh = (payload.starting_soc_percent / 100.0) * usable_battery_kwh_used
            warnings.append(
                f"Insufficient battery: trip requires {predicted_kwh:.2f} kWh "
                f"({raw_consumed_pct:.1f}% SoC), exceeding starting SoC of "
                f"{payload.starting_soc_percent:.1f}% ({available_kwh:.2f} kWh available). "
                "Charging stop required."
            )
        elif low_battery_warning:
            warnings.append(
                f"Low battery warning: projected remaining SoC is {clamped_remaining_soc_pct:.1f}%, "
                f"at or below the {payload.low_battery_threshold_percent:.1f}% safety threshold."
            )

    limitations_notice = base_limitations_notice
    if battery_capacity_source == "derived_from_gross_kwh":
        limitations_notice = (
            f"{limitations_notice} Usable battery capacity was conservatively derived as 92% of gross kWh."
        )
    elif battery_capacity_source == "unavailable_missing_capacity":
        limitations_notice = (
            f"{limitations_notice} Battery SoC and remaining range are omitted because both "
            "usable_battery_kwh and battery_capacity_kwh are unknown."
        )

    return RangePredictResponse(
        vehicle_id=vehicle.id,
        vehicle_label=vehicle_label,
        vehicle_category=vehicle.category,  # type: ignore[arg-type]
        calculation_method=calculation_method,
        provenance_label=provenance_label,
        round_trip=payload.round_trip,
        total_distance_km=total_distance_km,
        predicted_kwh=predicted_kwh,
        wh_per_km=wh_per_km,
        legs=legs,
        factor_breakdown=combined_breakdown,
        fallback_triggered=fallback_triggered,
        fallback_reason=fallback_reason,
        model_version=model_version,
        starting_soc_percent=payload.starting_soc_percent,
        usable_battery_kwh_used=usable_battery_kwh_used,
        battery_capacity_source=battery_capacity_source,
        battery_consumed_percent=battery_consumed_percent,
        remaining_soc_percent=remaining_soc_percent,
        remaining_range_km=remaining_range_km,
        low_battery_warning=low_battery_warning,
        insufficient_battery=insufficient_battery,
        warnings=warnings,
        assumptions_used=assumptions_used,
        limitations_notice=limitations_notice,
    )
