"""Offline real-world Vehicle Energy Dataset (gsoh/VED) ML training package."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ml.train_ved_energy_model import (
        FEATURE_COLUMNS,
        VED_COVERED_CATEGORIES,
        VED_COVERED_PROFILES,
        VED_DATASET_LICENSE,
        VED_DATASET_NAME,
        VED_LIMITATIONS_DISCLOSURE,
        TrainingResult,
        ingest_ved_dynamic_telemetry,
        load_ved_static_metadata,
        register_ml_model_in_db,
        train_and_evaluate_ved_model,
    )

__all__ = [
    "FEATURE_COLUMNS",
    "TrainingResult",
    "VED_COVERED_CATEGORIES",
    "VED_COVERED_PROFILES",
    "VED_DATASET_LICENSE",
    "VED_DATASET_NAME",
    "VED_LIMITATIONS_DISCLOSURE",
    "ingest_ved_dynamic_telemetry",
    "load_ved_static_metadata",
    "register_ml_model_in_db",
    "train_and_evaluate_ved_model",
]


def __getattr__(name: str) -> Any:
    """Lazily expose package symbols so ``python -m ml.train_ved_energy_model`` avoids runpy warnings."""
    if name in __all__:
        from ml import train_ved_energy_model

        return getattr(train_ved_energy_model, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


def __dir__() -> list[str]:
    return sorted(__all__)
