"""Seed loaders and validation helpers for VoltPath reference datasets."""

from __future__ import annotations

from importlib import import_module
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.seeds.ev_seed_loader import (
        DEFAULT_SEED_PATH,
        TRACKED_SPEC_FIELDS,
        SeedCatalog,
        SeedProvenanceEntry,
        SeedSummary,
        SeedVehicleEntry,
        load_and_validate_seed,
        seed_ev_catalog,
    )

__all__ = [
    "DEFAULT_SEED_PATH",
    "TRACKED_SPEC_FIELDS",
    "SeedCatalog",
    "SeedProvenanceEntry",
    "SeedSummary",
    "SeedVehicleEntry",
    "load_and_validate_seed",
    "seed_ev_catalog",
]

_EXPORTED_ATTRS = frozenset(__all__)


def __getattr__(name: str) -> Any:
    """Lazily expose seed loader symbols so `python -m app.seeds.ev_seed_loader` runs warning-free."""
    if name in _EXPORTED_ATTRS:
        module = import_module("app.seeds.ev_seed_loader")
        return getattr(module, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
