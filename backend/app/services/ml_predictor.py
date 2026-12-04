"""Empirical ML energy prediction service with strict coverage gating and Physics fallback."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.ml_model import MLModel
from app.models.vehicle import Vehicle
from app.schemas.predict import (
    MLModelResponse,
    MLPredictRequest,
    MLPredictResponse,
    SpecAssumption,
)
from app.services.energy_physics import (
    CATEGORY_PHYSICS_BASELINES,
    build_vehicle_label,
    calculate_physics_energy,
)

FEATURE_COLUMNS: tuple[str, ...] = (
    "distance_km",
    "avg_speed_kmh",
    "curb_weight_kg",
    "ambient_temp_c",
    "hvac_kw",
)

_BACKEND_ROOT = Path(__file__).resolve().parents[2]


def _resolve_artifact_path(artifact_path: str) -> Path | None:
    """Locate an existing ML artifact file from an absolute or backend-relative path."""
    cleaned = artifact_path.strip()
    if not cleaned:
        return None

    candidate = Path(cleaned)
    if candidate.is_absolute():
        return candidate if candidate.is_file() else None

    search_roots = (
        _BACKEND_ROOT / candidate,
        Path.cwd() / candidate,
        _BACKEND_ROOT.parent / candidate,
    )
    for resolved in search_roots:
        if resolved.is_file():
            return resolved
    return None


def _load_joblib_model(artifact_path: str | None) -> Any | None:
    """Safely load a serialized scikit-learn/joblib pipeline, returning None if missing/invalid."""
    if not artifact_path:
        return None
    resolved = _resolve_artifact_path(artifact_path)
    if resolved is None:
        return None
    try:
        return joblib.load(resolved)
    except Exception:
        return None


def get_active_ml_model(db: Session) -> MLModel | None:
    """Return the active empirical MLModel ordered by most recently trained."""
    stmt = (
        select(MLModel)
        .where(MLModel.is_active.is_(True))
        .order_by(MLModel.trained_at.desc(), MLModel.id.desc())
        .limit(1)
    )
    return db.scalar(stmt)


def _format_covered_scope(covered_profiles: dict[str, Any]) -> str:
    """Format allowed vehicle/powertrain scope from covered_profiles for user disclosure."""
    entries = covered_profiles.get("allowed_makes_models")
    labels: list[str] = []
    if isinstance(entries, list):
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            make = str(entry.get("make") or "").strip()
            model = str(entry.get("model") or "").strip()
            year_range = entry.get("model_year_range")
            years_list = entry.get("model_years")
            base = f"{make} {model}".strip()
            if not base:
                continue
            if isinstance(year_range, (list, tuple)) and len(year_range) == 2:
                y0, y1 = int(year_range[0]), int(year_range[1])
                if y0 == y1:
                    labels.append(f"{y0} {base}")
                else:
                    labels.append(f"{base} ({y0}-{y1})")
            elif isinstance(years_list, list) and years_list:
                years_str = ",".join(str(int(y)) for y in years_list)
                labels.append(f"{base} ({years_str})")
            else:
                labels.append(base)

    scope_parts: list[str] = []
    if labels:
        scope_parts.append(", ".join(labels))
    else:
        scope_parts.append("no allowed_makes_models declared")

    powertrain = str(covered_profiles.get("powertrain") or "unspecified").strip()
    scope_parts.append(f"powertrain={powertrain}")

    source_vehicles = covered_profiles.get("source_vehicles")
    if isinstance(source_vehicles, str) and source_vehicles.strip():
        scope_parts.append(source_vehicles.strip())

    return "; ".join(scope_parts)


def _entry_matches_vehicle(vehicle: Vehicle, entry: dict[str, Any]) -> bool:
    """Return True only when a Vehicle strictly satisfies an allowed_makes_models profile rule."""
    entry_make = str(entry.get("make") or "").strip().casefold()
    entry_model = str(entry.get("model") or "").strip().casefold()
    if not entry_make or not entry_model:
        return False

    if vehicle.make.strip().casefold() != entry_make:
        return False
    if vehicle.model.strip().casefold() != entry_model:
        return False

    if "category" in entry and entry["category"] is not None:
        if str(entry["category"]).strip() != vehicle.category:
            return False
    if "categories" in entry and entry["categories"] is not None:
        allowed_cats = {str(c).strip() for c in entry["categories"]}
        if vehicle.category not in allowed_cats:
            return False

    year_range = entry.get("model_year_range")
    if year_range is not None:
        if not isinstance(year_range, (list, tuple)) or len(year_range) != 2:
            return False
        if vehicle.model_year is None:
            return False
        if not (int(year_range[0]) <= int(vehicle.model_year) <= int(year_range[1])):
            return False

    years_list = entry.get("model_years")
    if years_list is not None:
        if not isinstance(years_list, list) or vehicle.model_year is None:
            return False
        if int(vehicle.model_year) not in {int(y) for y in years_list}:
            return False

    if "variant" in entry and entry["variant"] is not None:
        if (vehicle.variant or "").strip().casefold() != str(entry["variant"]).strip().casefold():
            return False
    if "variants" in entry and entry["variants"] is not None:
        allowed_variants = {str(v).strip().casefold() for v in entry["variants"]}
        if (vehicle.variant or "").strip().casefold() not in allowed_variants:
            return False

    return True


def _check_model_applicability(vehicle: Vehicle, active_model: MLModel) -> tuple[bool, str]:
    """Enforce exact category AND vehicle/powertrain profile applicability for an MLModel."""
    covered_categories = [str(cat).strip() for cat in (active_model.covered_categories or [])]
    if vehicle.category not in covered_categories:
        return (
            False,
            f"Vehicle category '{vehicle.category}' is outside active ML model '{active_model.version}' "
            f"covered_categories={covered_categories or []}. Real-world empirical telemetry is "
            f"unavailable for '{vehicle.category}'; routed to the Physics-Based Energy Calculator "
            "(estimated — physics_model).",
        )

    metrics = (
        active_model.real_validation_metrics
        if isinstance(active_model.real_validation_metrics, dict)
        else {}
    )
    covered_profiles = metrics.get("covered_profiles")
    if not isinstance(covered_profiles, dict) or not covered_profiles:
        return (
            False,
            f"Active ML model '{active_model.version}' does not declare real_validation_metrics['covered_profiles'] "
            f"for category '{vehicle.category}'; refusing unverified extrapolation and routing to the "
            "Physics-Based Energy Calculator (estimated — physics_model).",
        )

    scope_desc = _format_covered_scope(covered_profiles)
    vehicle_label = build_vehicle_label(vehicle)

    powertrain = str(covered_profiles.get("powertrain") or "").strip().lower()
    vehicle_text = f"{vehicle.model} {vehicle.variant or ''}".lower()
    vehicle_is_hybrid_labeled = "phev" in vehicle_text or "plug-in hybrid" in vehicle_text
    if powertrain != "pure_ev" or vehicle_is_hybrid_labeled:
        return (
            False,
            f"Vehicle '{vehicle_label}' (category '{vehicle.category}') does not match active ML model "
            f"'{active_model.version}' pure-EV powertrain scope ({scope_desc}); routed to the "
            "Physics-Based Energy Calculator (estimated — physics_model).",
        )

    allowed_makes_models = covered_profiles.get("allowed_makes_models")
    if not isinstance(allowed_makes_models, list) or not allowed_makes_models:
        return (
            False,
            f"Active ML model '{active_model.version}' does not list allowed_makes_models in covered_profiles "
            f"for category '{vehicle.category}'; routed to the Physics-Based Energy Calculator "
            "(estimated — physics_model).",
        )

    matched = any(
        isinstance(entry, dict) and _entry_matches_vehicle(vehicle, entry)
        for entry in allowed_makes_models
    )
    if not matched:
        return (
            False,
            f"Vehicle '{vehicle_label}' (category '{vehicle.category}') is outside active ML model "
            f"'{active_model.version}' verified empirical profile scope ({scope_desc}); routed to the "
            "Physics-Based Energy Calculator (estimated — physics_model).",
        )

    return True, ""


def _build_physics_fallback(
    *,
    vehicle: Vehicle,
    payload: MLPredictRequest,
    model_info: MLModelResponse | None,
    fallback_reason: str,
    coverage_disclosure: str,
) -> MLPredictResponse:
    """Run deterministic physics calculation and return an explicit ML-fallback response."""
    phys = calculate_physics_energy(vehicle, payload)
    limitations_notice = f"{phys.limitations_notice} {coverage_disclosure}".strip()
    return MLPredictResponse(
        vehicle_id=phys.vehicle_id,
        vehicle_label=phys.vehicle_label,
        vehicle_category=phys.vehicle_category,
        requested_mode="ml_empirical",
        calculation_method="physics",
        provenance_label="estimated — physics_model",
        ml_used=False,
        fallback_triggered=True,
        fallback_reason=fallback_reason,
        predicted_kwh=phys.predicted_kwh,
        wh_per_km=phys.wh_per_km,
        trip_duration_hours=phys.trip_duration_hours,
        model_info=model_info,
        coverage_disclosure=coverage_disclosure,
        limitations_notice=limitations_notice,
        physics_factor_breakdown=phys.factor_breakdown,
        assumptions_used=phys.assumptions_used,
    )


def _resolve_ml_curb_weight(
    vehicle: Vehicle,
    payload: MLPredictRequest,
    assumptions_used: list[SpecAssumption],
) -> float:
    """Resolve curb_weight_kg via override -> DB value -> category baseline without mutating ORM."""
    if payload.curb_weight_override_kg is not None:
        return float(payload.curb_weight_override_kg)
    if vehicle.curb_weight_kg is not None:
        return float(vehicle.curb_weight_kg)

    baseline = CATEGORY_PHYSICS_BASELINES[vehicle.category]
    assumptions_used.append(
        SpecAssumption(
            field_name="curb_weight_kg",
            assumed_value=baseline.curb_weight_kg,
            unit="kg",
            basis=(
                f"Category engineering baseline for '{vehicle.category}' used for ML feature "
                "'curb_weight_kg' because vehicle.curb_weight_kg is unknown/null in catalog."
            ),
        )
    )
    return float(baseline.curb_weight_kg)


def predict_energy_ml(
    db: Session,
    vehicle: Vehicle,
    payload: MLPredictRequest,
) -> MLPredictResponse:
    """Predict trip energy via active empirical ML when strictly covered, else fall back to Physics."""
    active_model = get_active_ml_model(db)
    if active_model is None:
        reason = (
            f"No active empirical ML model is registered in ml_models for category '{vehicle.category}'; "
            "routed to the Physics-Based Energy Calculator (estimated — physics_model)."
        )
        return _build_physics_fallback(
            vehicle=vehicle,
            payload=payload,
            model_info=None,
            fallback_reason=reason,
            coverage_disclosure=(
                f"Empirical ML prediction is unavailable for '{build_vehicle_label(vehicle)}' "
                f"(category '{vehicle.category}') because no active real-data ML model is registered."
            ),
        )

    model_info = MLModelResponse.model_validate(active_model)
    is_applicable, gate_reason = _check_model_applicability(vehicle, active_model)
    if not is_applicable:
        return _build_physics_fallback(
            vehicle=vehicle,
            payload=payload,
            model_info=model_info,
            fallback_reason=gate_reason,
            coverage_disclosure=gate_reason,
        )

    pipeline = _load_joblib_model(active_model.artifact_path)
    if pipeline is None:
        reason = (
            f"Active ML model '{active_model.version}' artifact file could not be loaded from disk "
            f"(artifact_path={active_model.artifact_path!r}); routed to the Physics-Based Energy "
            "Calculator (estimated — physics_model)."
        )
        return _build_physics_fallback(
            vehicle=vehicle,
            payload=payload,
            model_info=model_info,
            fallback_reason=reason,
            coverage_disclosure=reason,
        )

    assumptions_used: list[SpecAssumption] = []
    curb_weight_kg = _resolve_ml_curb_weight(vehicle, payload, assumptions_used)

    baseline = CATEGORY_PHYSICS_BASELINES[vehicle.category]
    hvac_kw = 0.0
    if payload.ac_hvac_enabled and baseline.supports_cabin_hvac:
        hvac_scale = min(1.2, 0.25 + 0.75 * (abs(payload.ambient_temp_c - 22.0) / 20.0))
        hvac_kw = float(baseline.hvac_kw * hvac_scale)

    feature_row = {
        "distance_km": float(payload.distance_km),
        "avg_speed_kmh": float(payload.speed_kmh),
        "curb_weight_kg": curb_weight_kg,
        "ambient_temp_c": float(payload.ambient_temp_c),
        "hvac_kw": hvac_kw,
    }
    try:
        import pandas as pd

        features_input = pd.DataFrame([feature_row], columns=list(FEATURE_COLUMNS))
    except ImportError:
        features_input = np.asarray(
            [[feature_row[col] for col in FEATURE_COLUMNS]],
            dtype=float,
        )

    try:
        raw_preds = pipeline.predict(features_input)
        wh_per_km_raw = float(raw_preds[0])
    except Exception as exc:
        reason = (
            f"Active ML model '{active_model.version}' failed during inference ({type(exc).__name__}); "
            "routed to the Physics-Based Energy Calculator (estimated — physics_model)."
        )
        return _build_physics_fallback(
            vehicle=vehicle,
            payload=payload,
            model_info=model_info,
            fallback_reason=reason,
            coverage_disclosure=reason,
        )

    if not math.isfinite(wh_per_km_raw) or wh_per_km_raw <= 0.0:
        reason = (
            f"Active ML model '{active_model.version}' returned non-finite or non-positive prediction "
            f"({wh_per_km_raw!r} Wh/km); routed to the Physics-Based Energy Calculator "
            "(estimated — physics_model)."
        )
        return _build_physics_fallback(
            vehicle=vehicle,
            payload=payload,
            model_info=model_info,
            fallback_reason=reason,
            coverage_disclosure=reason,
        )

    wh_per_km = round(wh_per_km_raw, 2)
    if wh_per_km <= 0.0:
        wh_per_km = wh_per_km_raw

    predicted_kwh = round((wh_per_km * payload.distance_km) / 1000.0, 4)
    if predicted_kwh <= 0.0:
        predicted_kwh = (wh_per_km_raw * payload.distance_km) / 1000.0

    trip_duration_hours = round(payload.distance_km / payload.speed_kmh, 4)

    metrics = active_model.real_validation_metrics or {}
    covered_profiles = metrics.get("covered_profiles")
    scope_desc = (
        _format_covered_scope(covered_profiles)
        if isinstance(covered_profiles, dict)
        else str(active_model.covered_categories)
    )
    dataset_origin = metrics.get("dataset_origin", "unknown")
    split_strategy = metrics.get("split_strategy", "unknown")

    vehicle_label = build_vehicle_label(vehicle)
    coverage_disclosure = (
        f"Predicted using empirical ML model '{active_model.version}' (estimated — ml_model). "
        f"Vehicle '{vehicle_label}' (category '{vehicle.category}') is within verified model scope "
        f"({scope_desc}; dataset_origin={dataset_origin}; split_strategy={split_strategy}). "
        "Model features: distance_km, avg_speed_kmh, curb_weight_kg, ambient_temp_c, hvac_kw "
        "(elevation grade, road condition, and payload_kg are not modeled by raw VED features)."
    )

    limitations_parts = [active_model.limitations_disclosure]
    if dataset_origin == "synthetic_test_fixture":
        limitations_parts.append(
            "NOTE: Active model was trained on synthetic_test_fixture data for pipeline verification only; "
            "validation metrics do not represent real-world empirical accuracy."
        )
    if assumptions_used:
        assumed_fields = ", ".join(item.field_name for item in assumptions_used)
        limitations_parts.append(
            f"Category engineering baseline used for missing vehicle specs: {assumed_fields}."
        )

    return MLPredictResponse(
        vehicle_id=vehicle.id,
        vehicle_label=vehicle_label,
        vehicle_category=vehicle.category,  # type: ignore[arg-type]
        requested_mode="ml_empirical",
        calculation_method="ml_empirical",
        provenance_label="estimated — ml_model",
        ml_used=True,
        fallback_triggered=False,
        fallback_reason=None,
        predicted_kwh=predicted_kwh,
        wh_per_km=wh_per_km,
        trip_duration_hours=trip_duration_hours,
        model_info=model_info,
        coverage_disclosure=coverage_disclosure,
        limitations_notice=" ".join(limitations_parts),
        physics_factor_breakdown=None,
        assumptions_used=assumptions_used,
    )
