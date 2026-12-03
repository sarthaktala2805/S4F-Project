"""Offline real-world gsoh/VED ingestion, training, held-out evaluation, and DB registry.

VoltPath strictly separates deterministic physics energy calculation from empirical ML
models trained on real-world telemetry (ADR-003, ADR-004). This module ingests authentic
``gsoh/VED`` static XLSX/CSV metadata and dynamic weekly CSV telemetry, defaults strictly
to pure EVs (``EngineType == 'EV'``), evaluates via ``GroupShuffleSplit`` by ``VehId``
whenever at least 2 vehicles exist, exports ``.joblib`` + metadata JSON artifacts, and
enforces production isolation against synthetic test fixtures.
"""

from __future__ import annotations

import argparse
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
import glob
import json
from pathlib import Path
import sys
from typing import Any, Literal

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import GroupShuffleSplit, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
import sqlalchemy as sa
from sqlalchemy.orm import Session

_BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.db.session import SessionLocal  # noqa: E402
from app.models.ml_model import MLModel  # noqa: E402

DatasetOrigin = Literal["authentic_ved", "synthetic_test_fixture"]

LBS_TO_KG: float = 0.45359237
MAX_TIMESTAMP_GAP_MS: float = 60_000.0
MIN_TRIP_DISTANCE_KM: float = 0.5
MIN_TRIP_KWH: float = 0.01
MIN_WH_PER_KM: float = 10.0
MAX_WH_PER_KM: float = 1000.0

ALGORITHM_NAME: str = "GradientBoostingRegressor (SimpleImputer + StandardScaler Pipeline)"

VED_DATASET_NAME: str = "Vehicle Energy Dataset (VED) — gsoh/VED Pure EV Telemetry Subset"

# Must stay <= 512 chars to fit MLModel.training_dataset_license (String(512)) on PostgreSQL.
VED_DATASET_LICENSE: str = (
    "gsoh/VED repo & hosted CSV/XLSX data: Apache-2.0 (retain LICENSE/NOTICE, state changes, "
    "cite Oh et al. IEEE T-ITS 2020; software-license-on-data caveats apply). Distinct from "
    "zhangsl2013/eVED: repo code is Apache-2.0, while external Bitbucket dataset files are "
    "enriched via OpenStreetMap (ODbL) & Google Maps API ToS — NEVER assume Apache-2.0 covers "
    "eVED dataset files."
)

VED_COVERED_CATEGORIES: list[str] = ["car"]

VED_COVERED_PROFILES: dict[str, Any] = {
    "powertrain": "pure_ev",
    "allowed_makes_models": [
        {"make": "Nissan", "model": "Leaf", "model_year_range": [2013, 2013]}
    ],
    "source_vehicles": "3 pure EVs (all 2013 Nissan Leaf) out of 27 PHEV/EVs in gsoh/VED",
    "region": "Ann Arbor, Michigan, USA",
}

VED_LIMITATIONS_DISCLOSURE: str = (
    "gsoh/VED contains 383 total vehicles including 27 PHEV/EVs, of which only 3 are pure EVs "
    "(all 2013 Nissan Leaf models) operating in Ann Arbor, Michigan, USA. It does NOT validate "
    "arbitrary global electric cars (e.g., Tata Nexon.ev, Hyundai IONIQ 5), has zero coverage "
    "for two-wheelers, three-wheelers, buses, trucks, vans, pickups, or commercial EVs, and "
    "lacks road grade or Indian traffic/climate/road conditions. Unsupported vehicles and "
    "categories must use the Physics-Based Energy Calculator."
)

FEATURE_COLUMNS: tuple[str, ...] = (
    "distance_km",
    "avg_speed_kmh",
    "curb_weight_kg",
    "ambient_temp_c",
    "hvac_kw",
)

REQUIRED_STATIC_COLUMNS: tuple[str, ...] = (
    "VehId",
    "EngineType",
    "Generalized_Weight[lb]",
)

REQUIRED_DYNAMIC_COLUMNS: tuple[str, ...] = (
    "VehId",
    "Trip",
    "Timestamp(ms)",
    "Vehicle Speed[km/h]",
    "Outside Air Temperature[DegC]",
    "HV Battery Current[A]",
    "HV Battery Voltage[V]",
)

TRIP_OUTPUT_COLUMNS: tuple[str, ...] = (
    "veh_id",
    "trip_id",
    "engine_type",
    "distance_km",
    "avg_speed_kmh",
    "curb_weight_kg",
    "ambient_temp_c",
    "hvac_kw",
    "trip_kwh",
    "wh_per_km",
)

_NA_STRINGS: tuple[str, ...] = ("NO DATA", "no data", "No Data", "NA", "N/A", "nan", "NaN", "")


@dataclass(frozen=True)
class TrainingResult:
    """Artifacts, provenance, and held-out evaluation metrics from VED training."""

    version: str
    algorithm: str
    training_dataset_name: str
    training_dataset_license: str
    covered_categories: list[str]
    limitations_disclosure: str
    real_validation_metrics: dict[str, Any]
    artifact_path: Path
    metadata_path: Path
    dataset_origin: DatasetOrigin
    source_files: list[str]
    dataset_scope: str
    covered_profiles: dict[str, Any]
    split_strategy: str
    split_limitations: list[str]
    trained_at: datetime


def _clean_numeric_series(series: pd.Series) -> pd.Series:
    """Convert VED numeric columns containing 'NO DATA' strings into float64 with NaN."""
    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors="coerce")
    cleaned = series.astype("string").str.strip()
    cleaned = cleaned.mask(cleaned.isin(_NA_STRINGS), pd.NA)
    return pd.to_numeric(cleaned, errors="coerce")


def load_ved_static_metadata(static_path: Path | str) -> pd.DataFrame:
    """Load authentic gsoh/VED static XLSX (via openpyxl) or CSV metadata.

    Validates ``VehId``, ``EngineType``, and ``Generalized_Weight[lb]``, converts pounds
    to kilograms (``curb_weight_kg``), and handles ``NO DATA`` entries as ``NaN``.
    """
    path = Path(static_path)
    if not path.exists():
        raise FileNotFoundError(f"VED static metadata file not found: {path}")

    suffix = path.suffix.lower()
    if suffix in {".xlsx", ".xls"}:
        raw_df = pd.read_excel(path, engine="openpyxl")
    elif suffix == ".csv":
        raw_df = pd.read_csv(path, na_values=list(_NA_STRINGS), keep_default_na=True)
    else:
        raise ValueError(
            f"Unsupported VED static file format '{path.suffix}'; expected .xlsx or .csv"
        )

    df = raw_df.copy()
    df.columns = [str(col).strip() for col in df.columns]

    missing_cols = [col for col in REQUIRED_STATIC_COLUMNS if col not in df.columns]
    if missing_cols:
        raise ValueError(
            f"Static VED file '{path}' is missing required headers: {missing_cols}"
        )

    veh_id_series = _clean_numeric_series(df["VehId"])
    df = df.loc[veh_id_series.notna()].copy()
    df["veh_id"] = veh_id_series.loc[df.index].astype("int64")

    engine_raw = df["EngineType"].where(df["EngineType"].notna(), "")
    df["engine_type"] = engine_raw.astype(str).str.strip().str.upper()

    weight_lbs = _clean_numeric_series(df["Generalized_Weight[lb]"])
    curb_kg = weight_lbs * LBS_TO_KG
    df["curb_weight_kg"] = curb_kg.where(curb_kg > 0.0, np.nan).astype("float64")

    df = df.drop_duplicates(subset=["veh_id"], keep="first").reset_index(drop=True)
    return df


def _normalize_static_dataframe(static_df: pd.DataFrame) -> pd.DataFrame:
    """Normalize either a raw or pre-loaded static metadata DataFrame."""
    df = static_df.copy()
    df.columns = [str(col).strip() for col in df.columns]

    if "veh_id" not in df.columns:
        if "VehId" not in df.columns:
            raise ValueError("static_df must contain 'veh_id' or 'VehId'")
        veh_id_series = _clean_numeric_series(df["VehId"])
        df = df.loc[veh_id_series.notna()].copy()
        df["veh_id"] = veh_id_series.loc[df.index].astype("int64")
    else:
        df["veh_id"] = pd.to_numeric(df["veh_id"], errors="coerce")
        df = df.loc[df["veh_id"].notna()].copy()
        df["veh_id"] = df["veh_id"].astype("int64")

    if "engine_type" not in df.columns:
        if "EngineType" not in df.columns:
            raise ValueError("static_df must contain 'engine_type' or 'EngineType'")
        engine_raw = df["EngineType"].where(df["EngineType"].notna(), "")
        df["engine_type"] = engine_raw.astype(str).str.strip().str.upper()
    else:
        engine_raw = df["engine_type"].where(df["engine_type"].notna(), "")
        df["engine_type"] = engine_raw.astype(str).str.strip().str.upper()

    if "curb_weight_kg" not in df.columns:
        if "Generalized_Weight[lb]" not in df.columns:
            raise ValueError(
                "static_df must contain 'curb_weight_kg' or 'Generalized_Weight[lb]'"
            )
        weight_lbs = _clean_numeric_series(df["Generalized_Weight[lb]"])
        curb_kg = weight_lbs * LBS_TO_KG
        df["curb_weight_kg"] = curb_kg.where(curb_kg > 0.0, np.nan).astype("float64")
    else:
        df["curb_weight_kg"] = pd.to_numeric(df["curb_weight_kg"], errors="coerce")

    return df.drop_duplicates(subset=["veh_id"], keep="first").reset_index(drop=True)


def _compute_hvac_kw_series(df: pd.DataFrame) -> pd.Series:
    """Compute per-row HVAC load (kW) without double-counting AC kW and AC Watts."""
    if "Air Conditioning Power[kW]" in df.columns:
        ac_kw_col = _clean_numeric_series(df["Air Conditioning Power[kW]"])
    else:
        ac_kw_col = pd.Series(np.nan, index=df.index, dtype="float64")

    if "Air Conditioning Power[Watts]" in df.columns:
        ac_watts_col = _clean_numeric_series(df["Air Conditioning Power[Watts]"])
    else:
        ac_watts_col = pd.Series(np.nan, index=df.index, dtype="float64")

    if "Heater Power[Watts]" in df.columns:
        heater_watts_col = _clean_numeric_series(df["Heater Power[Watts]"])
    else:
        heater_watts_col = pd.Series(np.nan, index=df.index, dtype="float64")

    ac_kw = np.where(
        ac_kw_col.notna() & (ac_kw_col > 0.0),
        ac_kw_col,
        np.where(
            ac_watts_col.notna(),
            ac_watts_col / 1000.0,
            ac_kw_col.fillna(0.0),
        ),
    )
    ac_kw = np.maximum(0.0, np.nan_to_num(ac_kw, nan=0.0))
    heater_kw = np.maximum(0.0, heater_watts_col.fillna(0.0).to_numpy(dtype=float) / 1000.0)
    return pd.Series(ac_kw + heater_kw, index=df.index, dtype="float64")


def ingest_ved_dynamic_telemetry(
    csv_paths: Sequence[Path | str] | Path | str,
    static_df: pd.DataFrame | None = None,
    include_phev: bool = False,
) -> pd.DataFrame:
    """Ingest authentic gsoh/VED dynamic CSV telemetry into per-trip energy records.

    When ``static_df`` is provided, inner-joins on ``VehId`` and filters strictly to
    ``EngineType == 'EV'`` by default (excluding ``ICE`` and ``PHEV`` unless
    ``include_phev=True`` is explicitly requested).
    """
    if isinstance(csv_paths, (str, Path)):
        normalized_paths = [Path(csv_paths)]
    else:
        normalized_paths = [Path(p) for p in csv_paths]

    if not normalized_paths:
        raise ValueError("At least one dynamic VED CSV path is required.")

    frames: list[pd.DataFrame] = []
    for path in normalized_paths:
        if not path.exists():
            raise FileNotFoundError(f"Dynamic VED telemetry CSV not found: {path}")
        raw_df = pd.read_csv(
            path,
            na_values=list(_NA_STRINGS),
            keep_default_na=True,
            low_memory=False,
        )
        raw_df.columns = [str(col).strip() for col in raw_df.columns]
        missing_cols = [col for col in REQUIRED_DYNAMIC_COLUMNS if col not in raw_df.columns]
        if missing_cols:
            raise ValueError(
                f"Dynamic VED CSV '{path}' is missing required headers: {missing_cols}"
            )
        frames.append(raw_df)

    combined = pd.concat(frames, ignore_index=True)

    work = pd.DataFrame(index=combined.index)
    work["veh_id"] = _clean_numeric_series(combined["VehId"])
    work["trip_id"] = _clean_numeric_series(combined["Trip"])
    work["timestamp_ms"] = _clean_numeric_series(combined["Timestamp(ms)"])
    work["speed_kmh"] = _clean_numeric_series(combined["Vehicle Speed[km/h]"])
    work["ambient_temp_c"] = _clean_numeric_series(combined["Outside Air Temperature[DegC]"])
    work["batt_current_a"] = _clean_numeric_series(combined["HV Battery Current[A]"])
    work["batt_voltage_v"] = _clean_numeric_series(combined["HV Battery Voltage[V]"])
    work["hvac_kw"] = _compute_hvac_kw_series(combined)

    required_row_cols = [
        "veh_id",
        "trip_id",
        "timestamp_ms",
        "speed_kmh",
        "batt_current_a",
        "batt_voltage_v",
    ]
    work = work.dropna(subset=required_row_cols).copy()
    if work.empty:
        return pd.DataFrame(columns=list(TRIP_OUTPUT_COLUMNS))

    work["veh_id"] = work["veh_id"].astype("int64")
    work["trip_id"] = work["trip_id"].astype("int64")

    if static_df is not None:
        norm_static = _normalize_static_dataframe(static_df)
        allowed_types = {"EV", "PHEV"} if include_phev else {"EV"}
        filtered_static = norm_static.loc[
            norm_static["engine_type"].isin(allowed_types),
            ["veh_id", "engine_type", "curb_weight_kg"],
        ]
        work = work.merge(filtered_static, on="veh_id", how="inner")
    else:
        work["engine_type"] = "UNKNOWN"
        work["curb_weight_kg"] = np.nan

    if work.empty:
        return pd.DataFrame(columns=list(TRIP_OUTPUT_COLUMNS))

    work = work.sort_values(
        by=["veh_id", "trip_id", "timestamp_ms"],
        kind="mergesort",
    ).reset_index(drop=True)

    trip_records: list[dict[str, Any]] = []
    for (veh_id, trip_id), group in work.groupby(["veh_id", "trip_id"], sort=True):
        if len(group) < 2:
            continue

        t_ms = group["timestamp_ms"].to_numpy(dtype=float)
        dt_ms = np.diff(t_ms)
        valid_steps = (dt_ms > 0.0) & (dt_ms <= MAX_TIMESTAMP_GAP_MS)
        if not np.any(valid_steps):
            continue

        dt_hr = dt_ms[valid_steps] / 3_600_000.0
        total_hr = float(np.sum(dt_hr))
        if total_hr <= 0.0:
            continue

        speed = np.maximum(0.0, group["speed_kmh"].to_numpy(dtype=float))
        speed_avg = 0.5 * (speed[:-1][valid_steps] + speed[1:][valid_steps])
        distance_km = float(np.sum(speed_avg * dt_hr))
        if distance_km < MIN_TRIP_DISTANCE_KM:
            continue

        voltage = group["batt_voltage_v"].to_numpy(dtype=float)
        current = group["batt_current_a"].to_numpy(dtype=float)
        # gsoh/VED sign convention: negative battery current = discharge (+kW consumed),
        # positive battery current = regenerative braking / charging (-kW recovered).
        power_kw = -(voltage * current) / 1000.0
        power_avg = 0.5 * (power_kw[:-1][valid_steps] + power_kw[1:][valid_steps])
        trip_kwh = float(np.sum(power_avg * dt_hr))
        if trip_kwh <= MIN_TRIP_KWH:
            continue

        wh_per_km = (trip_kwh * 1000.0) / distance_km
        if not (MIN_WH_PER_KM <= wh_per_km <= MAX_WH_PER_KM):
            continue

        avg_speed_kmh = distance_km / total_hr
        temp_arr = group["ambient_temp_c"].to_numpy(dtype=float)
        ambient_temp_mean = (
            float(np.nanmean(temp_arr)) if np.any(np.isfinite(temp_arr)) else float("nan")
        )
        hvac_arr = group["hvac_kw"].to_numpy(dtype=float)
        hvac_kw_mean = (
            float(np.nanmean(hvac_arr)) if np.any(np.isfinite(hvac_arr)) else 0.0
        )

        curb_weight_val = group["curb_weight_kg"].iloc[0]
        curb_weight_kg = (
            float(curb_weight_val) if pd.notna(curb_weight_val) else float("nan")
        )

        trip_records.append(
            {
                "veh_id": int(veh_id),
                "trip_id": int(trip_id),
                "engine_type": str(group["engine_type"].iloc[0]),
                "distance_km": distance_km,
                "avg_speed_kmh": avg_speed_kmh,
                "curb_weight_kg": curb_weight_kg,
                "ambient_temp_c": ambient_temp_mean,
                "hvac_kw": hvac_kw_mean,
                "trip_kwh": trip_kwh,
                "wh_per_km": wh_per_km,
            }
        )

    if not trip_records:
        return pd.DataFrame(columns=list(TRIP_OUTPUT_COLUMNS))

    return pd.DataFrame(trip_records, columns=list(TRIP_OUTPUT_COLUMNS))


def train_and_evaluate_ved_model(
    trips_df: pd.DataFrame,
    output_dir: Path | str | None = None,
    version: str = "ved-ev-v1.0",
    dataset_origin: DatasetOrigin = "authentic_ved",
    source_files: Sequence[str] | None = None,
    include_phev: bool = False,
    test_size: float = 0.25,
    random_state: int = 42,
) -> TrainingResult:
    """Train GradientBoostingRegressor on VED trip records and evaluate on a held-out split."""
    if dataset_origin not in {"authentic_ved", "synthetic_test_fixture"}:
        raise ValueError(f"Unsupported dataset_origin: {dataset_origin}")

    if len(version) > 64:
        raise ValueError("Model version string must be <= 64 characters.")

    required_cols = set(FEATURE_COLUMNS) | {"veh_id", "trip_kwh", "wh_per_km"}
    missing = sorted(required_cols - set(trips_df.columns))
    if missing:
        raise ValueError(f"trips_df is missing required training columns: {missing}")

    if len(trips_df) < 10:
        raise ValueError(
            f"At least 10 valid trips are required for training and held-out evaluation; got {len(trips_df)}."
        )

    df = trips_df.reset_index(drop=True).copy()
    unique_vehicles = int(df["veh_id"].nunique())
    if unique_vehicles < 1:
        raise ValueError("trips_df must contain at least one valid VehId.")

    split_limitations: list[str] = []
    if unique_vehicles >= 2:
        splitter = GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=random_state)
        train_idx, test_idx = next(splitter.split(df, df["wh_per_km"], groups=df["veh_id"]))
        split_strategy = "group_shuffle_split_by_veh_id"
        if unique_vehicles <= 3:
            split_limitations.append(
                f"Small vehicle cohort ({unique_vehicles} distinct VehId values); "
                "GroupShuffleSplit tests unseen vehicles but reflects a very small fleet."
            )
    else:
        indices = np.arange(len(df))
        train_idx, test_idx = train_test_split(
            indices, test_size=test_size, random_state=random_state
        )
        split_strategy = "trip_level_single_vehicle_only (no unseen-vehicle generalization)"
        split_limitations.append(
            "Single-vehicle telemetry only (unique_vehicles == 1); trip-level split does NOT "
            "evaluate generalization to unseen vehicles."
        )

    train_df = df.iloc[train_idx].copy()
    test_df = df.iloc[test_idx].copy()

    train_veh_ids = sorted(int(v) for v in train_df["veh_id"].unique())
    test_veh_ids = sorted(int(v) for v in test_df["veh_id"].unique())
    if unique_vehicles >= 2 and not set(train_veh_ids).isdisjoint(set(test_veh_ids)):
        raise RuntimeError("Vehicle leakage detected between train and test splits.")

    X_train = train_df.loc[:, list(FEATURE_COLUMNS)]
    y_train = train_df["wh_per_km"].to_numpy(dtype=float)
    X_test = test_df.loc[:, list(FEATURE_COLUMNS)]
    y_test_wh = test_df["wh_per_km"].to_numpy(dtype=float)

    pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median", keep_empty_features=True)),
            ("scaler", StandardScaler()),
            ("regressor", GradientBoostingRegressor(random_state=random_state)),
        ]
    )
    pipeline.fit(X_train, y_train)

    y_pred_wh = pipeline.predict(X_test)
    y_true_kwh = test_df["trip_kwh"].to_numpy(dtype=float)
    y_pred_kwh = (y_pred_wh * test_df["distance_km"].to_numpy(dtype=float)) / 1000.0

    mae_kwh = float(mean_absolute_error(y_true_kwh, y_pred_kwh))
    rmse_kwh = float(root_mean_squared_error(y_true_kwh, y_pred_kwh))
    r2_kwh = float(r2_score(y_true_kwh, y_pred_kwh)) if len(test_df) >= 2 else None

    mae_wh_per_km = float(mean_absolute_error(y_test_wh, y_pred_wh))
    rmse_wh_per_km = float(root_mean_squared_error(y_test_wh, y_pred_wh))
    r2_wh_per_km = float(r2_score(y_test_wh, y_pred_wh)) if len(test_df) >= 2 else None

    if include_phev:
        dataset_scope = "pure_ev_and_phev_explicit_opt_in (EngineType in {'EV', 'PHEV'})"
        covered_profiles: dict[str, Any] = {
            **VED_COVERED_PROFILES,
            "powertrain": "pure_ev_plus_phev_explicit_opt_in",
            "phev_caveat": (
                "PHEV trips include hybrid ICE fuel operation (Fuel Rate[L/hr]); electrical "
                "battery kWh does not represent total energy."
            ),
        }
        limitations_disclosure = (
            f"{VED_LIMITATIONS_DISCLOSURE} NOTE: include_phev=True was explicitly enabled for "
            "this run, mixing PHEV electrical telemetry with pure EVs."
        )
    else:
        dataset_scope = "pure_ev_only (EngineType == 'EV')"
        covered_profiles = dict(VED_COVERED_PROFILES)
        limitations_disclosure = VED_LIMITATIONS_DISCLOSURE

    if dataset_origin == "synthetic_test_fixture":
        split_limitations.append(
            "Trained on synthetic_test_fixture telemetry; metrics verify pipeline math only "
            "and must never be presented as empirical real-world accuracy."
        )

    trained_at = datetime.now(timezone.utc)
    resolved_source_files = [str(item) for item in (source_files or [])]

    real_validation_metrics: dict[str, Any] = {
        "mae_kwh": round(mae_kwh, 6),
        "rmse_kwh": round(rmse_kwh, 6),
        "r2_kwh": round(r2_kwh, 6) if r2_kwh is not None else None,
        "mae_wh_per_km": round(mae_wh_per_km, 4),
        "rmse_wh_per_km": round(rmse_wh_per_km, 4),
        "r2_wh_per_km": round(r2_wh_per_km, 6) if r2_wh_per_km is not None else None,
        "sample_count": int(len(df)),
        "train_sample_count": int(len(train_df)),
        "test_sample_count": int(len(test_df)),
        "vehicle_count": unique_vehicles,
        "train_vehicle_count": len(train_veh_ids),
        "test_vehicle_count": len(test_veh_ids),
        "train_veh_ids": train_veh_ids,
        "test_veh_ids": test_veh_ids,
        "split_strategy": split_strategy,
        "split_limitations": split_limitations,
        "dataset_origin": dataset_origin,
        "source_files": resolved_source_files,
        "dataset_scope": dataset_scope,
        "covered_profiles": covered_profiles,
        "feature_columns": list(FEATURE_COLUMNS),
        "target_column": "wh_per_km",
        "trained_at": trained_at.isoformat(),
    }

    target_dir = Path(output_dir) if output_dir is not None else (_BACKEND_ROOT / "ml_artifacts")
    target_dir.mkdir(parents=True, exist_ok=True)

    artifact_path = target_dir / f"{version}.joblib"
    metadata_path = target_dir / f"{version}_metadata.json"

    joblib.dump(pipeline, artifact_path)

    metadata_payload = {
        "version": version,
        "algorithm": ALGORITHM_NAME,
        "training_dataset_name": VED_DATASET_NAME,
        "training_dataset_license": VED_DATASET_LICENSE,
        "covered_categories": list(VED_COVERED_CATEGORIES),
        "limitations_disclosure": limitations_disclosure,
        "artifact_path": artifact_path.as_posix(),
        "dataset_origin": dataset_origin,
        "source_files": resolved_source_files,
        "dataset_scope": dataset_scope,
        "covered_profiles": covered_profiles,
        "split_strategy": split_strategy,
        "split_limitations": split_limitations,
        "real_validation_metrics": real_validation_metrics,
        "trained_at": trained_at.isoformat(),
    }
    metadata_path.write_text(json.dumps(metadata_payload, indent=2), encoding="utf-8")

    return TrainingResult(
        version=version,
        algorithm=ALGORITHM_NAME,
        training_dataset_name=VED_DATASET_NAME,
        training_dataset_license=VED_DATASET_LICENSE,
        covered_categories=list(VED_COVERED_CATEGORIES),
        limitations_disclosure=limitations_disclosure,
        real_validation_metrics=real_validation_metrics,
        artifact_path=artifact_path,
        metadata_path=metadata_path,
        dataset_origin=dataset_origin,
        source_files=resolved_source_files,
        dataset_scope=dataset_scope,
        covered_profiles=covered_profiles,
        split_strategy=split_strategy,
        split_limitations=split_limitations,
        trained_at=trained_at,
    )


def register_ml_model_in_db(
    db: Session,
    result: TrainingResult,
    activate: bool = True,
    allow_fixture_for_test: bool = False,
) -> MLModel:
    """Persist trained model provenance and held-out metrics into ``ml_models``.

    Enforces a strict production integrity guard: ``synthetic_test_fixture`` runs are
    rejected unless ``allow_fixture_for_test=True`` is explicitly passed in isolated tests.
    """
    if result.dataset_origin != "authentic_ved" and not allow_fixture_for_test:
        raise ValueError("Synthetic test fixtures cannot be registered as production ML models")

    if len(result.training_dataset_license) > 512:
        raise ValueError("training_dataset_license exceeds 512-character column limit")

    if activate:
        db.execute(sa.update(MLModel).values(is_active=False))

    existing = db.scalar(sa.select(MLModel).where(MLModel.version == result.version))
    if existing is None:
        model = MLModel(
            version=result.version,
            algorithm=result.algorithm,
            training_dataset_name=result.training_dataset_name,
            training_dataset_license=result.training_dataset_license,
            covered_categories=list(result.covered_categories),
            real_validation_metrics=dict(result.real_validation_metrics),
            limitations_disclosure=result.limitations_disclosure,
            artifact_path=result.artifact_path.as_posix(),
            is_active=bool(activate),
            trained_at=result.trained_at,
        )
        db.add(model)
    else:
        existing.algorithm = result.algorithm
        existing.training_dataset_name = result.training_dataset_name
        existing.training_dataset_license = result.training_dataset_license
        existing.covered_categories = list(result.covered_categories)
        existing.real_validation_metrics = dict(result.real_validation_metrics)
        existing.limitations_disclosure = result.limitations_disclosure
        existing.artifact_path = result.artifact_path.as_posix()
        existing.is_active = bool(activate)
        existing.trained_at = result.trained_at
        model = existing

    db.commit()
    db.refresh(model)
    return model


def _expand_csv_inputs(patterns: Sequence[str]) -> list[Path]:
    """Expand file paths or glob patterns into a sorted, deduplicated list of Paths."""
    resolved: list[Path] = []
    seen: set[Path] = set()

    for raw_pattern in patterns:
        if any(char in raw_pattern for char in ("*", "?", "[")):
            matches = sorted(Path(match) for match in glob.glob(raw_pattern, recursive=True))
            if not matches:
                raise FileNotFoundError(f"No dynamic CSV files matched pattern: {raw_pattern}")
            for match in matches:
                if match.is_file() and match not in seen:
                    resolved.append(match)
                    seen.add(match)
        else:
            candidate = Path(raw_pattern)
            if not candidate.exists():
                raise FileNotFoundError(f"Dynamic CSV file not found: {candidate}")
            if candidate not in seen:
                resolved.append(candidate)
                seen.add(candidate)

    if not resolved:
        raise FileNotFoundError("No valid dynamic CSV files resolved from --dynamic-csv.")
    return resolved


def _build_arg_parser() -> argparse.ArgumentParser:
    """Create the CLI argument parser for offline gsoh/VED ML training."""
    parser = argparse.ArgumentParser(
        description=(
            "Train and evaluate VoltPath empirical EV energy consumption ML models "
            "from authentic gsoh/VED static XLSX/CSV and dynamic weekly CSV files."
        )
    )
    parser.add_argument(
        "--dynamic-csv",
        nargs="+",
        required=True,
        help="One or more gsoh/VED dynamic CSV file paths or glob patterns (e.g. VED_*.csv).",
    )
    parser.add_argument(
        "--static-file",
        type=Path,
        required=True,
        help=(
            "Required path to VED_Static_Data_PHEV&EV.xlsx (or VED static CSV) so ICE/PHEV "
            "vehicles cannot bypass EngineType == 'EV' filtering."
        ),
    )
    parser.add_argument(
        "--dataset-origin",
        choices=["authentic_ved", "synthetic_test_fixture"],
        default="authentic_ved",
        help="Provenance origin label (default: authentic_ved).",
    )
    parser.add_argument(
        "--include-phev",
        action="store_true",
        default=False,
        help="Explicitly include EngineType == 'PHEV' alongside pure EVs (default: False).",
    )
    parser.add_argument(
        "--version",
        default="ved-ev-v1.0",
        help="Model registry version tag (max 64 chars, default: ved-ev-v1.0).",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("ml_artifacts"),
        help="Directory where {version}.joblib and {version}_metadata.json are saved.",
    )
    parser.add_argument(
        "--register-db",
        action="store_true",
        default=False,
        help="Register the trained model and held-out metrics in the ml_models table.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for reproducible offline VED ingestion, training, and DB registry."""
    parser = _build_arg_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)

    csv_paths = _expand_csv_inputs(args.dynamic_csv)
    static_df = load_ved_static_metadata(args.static_file)
    trips_df = ingest_ved_dynamic_telemetry(
        csv_paths=csv_paths,
        static_df=static_df,
        include_phev=args.include_phev,
    )

    source_names = [args.static_file.name, *[p.name for p in csv_paths]]
    result = train_and_evaluate_ved_model(
        trips_df=trips_df,
        output_dir=args.output_dir,
        version=args.version,
        dataset_origin=args.dataset_origin,
        source_files=source_names,
        include_phev=args.include_phev,
    )

    if args.register_db:
        with SessionLocal() as db:
            register_ml_model_in_db(db=db, result=result, activate=True)

    summary = {
        "version": result.version,
        "dataset_origin": result.dataset_origin,
        "dataset_scope": result.dataset_scope,
        "artifact_path": result.artifact_path.as_posix(),
        "metadata_path": result.metadata_path.as_posix(),
        "real_validation_metrics": result.real_validation_metrics,
        "registered_in_db": bool(args.register_db),
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
