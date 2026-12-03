"""Prediction API endpoints for deterministic physics, empirical ML, and battery/range estimation."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.ml_model import MLModel
from app.models.vehicle import Vehicle
from app.schemas.predict import (
    MLModelListResponse,
    MLModelResponse,
    MLPredictRequest,
    MLPredictResponse,
    PhysicsPredictRequest,
    PhysicsPredictResponse,
    RangePredictRequest,
    RangePredictResponse,
)
from app.services.battery_estimator import estimate_battery_and_range
from app.services.energy_physics import calculate_physics_energy
from app.services.ml_predictor import _format_covered_scope, predict_energy_ml

router = APIRouter()


def _get_vehicle_or_404(db: Session, vehicle_id: int) -> Vehicle:
    """Fetch a Vehicle by primary key or raise HTTP 404."""
    vehicle = db.scalar(select(Vehicle).where(Vehicle.id == vehicle_id))
    if vehicle is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Vehicle with id={vehicle_id} was not found.",
        )
    return vehicle


@router.post(
    "/physics",
    response_model=PhysicsPredictResponse,
    summary="Estimate trip energy consumption via deterministic physics model",
)
def predict_physics(
    payload: PhysicsPredictRequest,
    db: Session = Depends(get_db),
) -> PhysicsPredictResponse:
    """Compute deterministic longitudinal physics energy consumption for a catalog EV."""
    vehicle = _get_vehicle_or_404(db, payload.vehicle_id)
    return calculate_physics_energy(vehicle, payload)


@router.post(
    "/range",
    response_model=RangePredictResponse,
    summary="Estimate single-leg or round-trip battery usage, remaining SoC, and driving range",
)
def predict_range(
    payload: RangePredictRequest,
    db: Session = Depends(get_db),
) -> RangePredictResponse:
    """Compute single-leg or round-trip battery usage, remaining SoC %, and range."""
    vehicle = _get_vehicle_or_404(db, payload.vehicle_id)
    return estimate_battery_and_range(vehicle, payload, db=db)


@router.post(
    "/ml",
    response_model=MLPredictResponse,
    summary="Predict trip energy consumption using real-data ML (with Physics fallback disclosure)",
)
def predict_ml(
    payload: MLPredictRequest,
    db: Session = Depends(get_db),
) -> MLPredictResponse:
    """Predict trip energy via active empirical ML when covered, else fall back to Physics."""
    vehicle = _get_vehicle_or_404(db, payload.vehicle_id)
    return predict_energy_ml(db, vehicle, payload)


@router.get(
    "/models",
    response_model=MLModelListResponse,
    summary="List real-data ML models, validation metrics, licenses, and coverage disclosures",
)
def list_ml_models(
    active_only: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> MLModelListResponse:
    """Return registered empirical ML models, held-out metrics, licenses, and gap disclosures."""
    stmt = select(MLModel)
    if active_only:
        stmt = stmt.where(MLModel.is_active.is_(True))
    stmt = stmt.order_by(MLModel.is_active.desc(), MLModel.trained_at.desc(), MLModel.id.desc())

    records = list(db.scalars(stmt).all())
    serialized = [MLModelResponse.model_validate(item) for item in records]
    active_model = next((item for item in serialized if item.is_active), None)

    if not serialized and not active_only:
        disclosure_notice = (
            "No empirical ML models are currently registered in ml_models. VoltPath trains and "
            "validates ML models exclusively on real-world open telemetry (e.g., gsoh/VED) and "
            "never fabricates metrics from synthetic physics data. Requests to /api/v1/predict/ml "
            "fall back to the Physics-Based Energy Calculator (estimated — physics_model)."
        )
    elif active_model is None:
        disclosure_notice = (
            "No active empirical ML model is enabled (is_active=True). Requests to "
            "/api/v1/predict/ml fall back to the Physics-Based Energy Calculator "
            "(estimated — physics_model) until a real-world ML model is activated."
        )
    else:
        covered_profiles = (
            active_model.real_validation_metrics.get("covered_profiles")
            if isinstance(active_model.real_validation_metrics, dict)
            else None
        )
        profile_scope = (
            _format_covered_scope(covered_profiles)
            if isinstance(covered_profiles, dict)
            else "no covered_profiles declared"
        )
        disclosure_notice = (
            f"VoltPath real-data-only ML policy: active model '{active_model.version}' applies "
            f"strictly to covered_categories={active_model.covered_categories} within verified "
            f"profile scope ({profile_scope}). Uncovered vehicle profiles and unsupported categories "
            "(two_wheeler, three_wheeler, bus, truck, van, pickup, commercial) transparently fall "
            "back to the Physics-Based Energy Calculator (estimated — physics_model)."
        )

    return MLModelListResponse(
        models=serialized,
        active_model=active_model,
        total=len(serialized),
        disclosure_notice=disclosure_notice,
    )
