"""Seed loaders and validation helpers for VoltPath reference datasets."""

from __future__ import annotations

from importlib import import_module
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from app.seeds.create_admin import upsert_admin_user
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
    from app.seeds.ocm_sync import (
        OCM_ATTRIBUTION,
        OCMConfigError,
        OCMSyncSummary,
        sync_ocm_india_stations,
    )
    from app.seeds.sdg_seed_loader import (
        DEFAULT_SDG_SEED_PATH,
        SDGSeedSummary,
        SeedSDGCatalog,
        SeedSDGCollaborationEntry,
        SeedSDGPartnerEntry,
        load_and_validate_sdg_seed,
        seed_sdg_hub,
    )
    from app.seeds.station_seed_loader import (
        DEFAULT_STATION_SEED_PATH,
        SeedConnectorEntry,
        SeedStationCatalog,
        SeedStationEntry,
        StationSeedSummary,
        load_and_validate_station_seed,
        seed_india_stations,
    )

_EXPORT_MODULE_MAP: dict[str, str] = {
    # Global EV catalog seed
    "DEFAULT_SEED_PATH": "app.seeds.ev_seed_loader",
    "TRACKED_SPEC_FIELDS": "app.seeds.ev_seed_loader",
    "SeedCatalog": "app.seeds.ev_seed_loader",
    "SeedProvenanceEntry": "app.seeds.ev_seed_loader",
    "SeedSummary": "app.seeds.ev_seed_loader",
    "SeedVehicleEntry": "app.seeds.ev_seed_loader",
    "load_and_validate_seed": "app.seeds.ev_seed_loader",
    "seed_ev_catalog": "app.seeds.ev_seed_loader",
    # India charging station seed
    "DEFAULT_STATION_SEED_PATH": "app.seeds.station_seed_loader",
    "SeedConnectorEntry": "app.seeds.station_seed_loader",
    "SeedStationCatalog": "app.seeds.station_seed_loader",
    "SeedStationEntry": "app.seeds.station_seed_loader",
    "StationSeedSummary": "app.seeds.station_seed_loader",
    "load_and_validate_station_seed": "app.seeds.station_seed_loader",
    "seed_india_stations": "app.seeds.station_seed_loader",
    # Optional OpenChargeMap sync
    "OCM_ATTRIBUTION": "app.seeds.ocm_sync",
    "OCMConfigError": "app.seeds.ocm_sync",
    "OCMSyncSummary": "app.seeds.ocm_sync",
    "sync_ocm_india_stations": "app.seeds.ocm_sync",
    # Curated sample SDG 17 Hub seed
    "DEFAULT_SDG_SEED_PATH": "app.seeds.sdg_seed_loader",
    "SDGSeedSummary": "app.seeds.sdg_seed_loader",
    "SeedSDGCatalog": "app.seeds.sdg_seed_loader",
    "SeedSDGCollaborationEntry": "app.seeds.sdg_seed_loader",
    "SeedSDGPartnerEntry": "app.seeds.sdg_seed_loader",
    "load_and_validate_sdg_seed": "app.seeds.sdg_seed_loader",
    "seed_sdg_hub": "app.seeds.sdg_seed_loader",
    # Safe Admin bootstrap utility
    "upsert_admin_user": "app.seeds.create_admin",
}

__all__ = list(_EXPORT_MODULE_MAP.keys())


def __getattr__(name: str) -> Any:
    """Lazily expose seed loader symbols so `python -m app.seeds.*` runs warning-free."""
    module_path = _EXPORT_MODULE_MAP.get(name)
    if module_path is not None:
        module = import_module(module_path)
        return getattr(module, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
