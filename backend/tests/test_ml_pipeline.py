"""Offline tests for VoltPath's gsoh/VED ML ingestion, training, and registry pipeline.

IMPORTANT PROVENANCE NOTICE:
``tests/fixtures/ved_sample_static.csv`` and ``tests/fixtures/ved_sample_trips.csv`` are
**synthetic test fixtures** formatted to match authentic ``gsoh/VED`` static and dynamic
CSV headers (``dataset_origin="synthetic_test_fixture"``). They are NOT real-world VED
observations, must never be cited as empirical model accuracy, and are strictly blocked from
registration in production ``backend/voltpath.db`` by ``allow_fixture_for_test=False``.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from alembic import command
from alembic.config import Config
import joblib
import openpyxl
import pandas as pd
import pytest
import sqlalchemy as sa
from sqlalchemy.orm import sessionmaker

from app.db.session import create_engine_for_url
from app.models.ml_model import MLModel
from ml import (
    FEATURE_COLUMNS,
    VED_COVERED_CATEGORIES,
    VED_COVERED_PROFILES,
    VED_DATASET_LICENSE,
    VED_DATASET_NAME,
    VED_LIMITATIONS_DISCLOSURE,
    ingest_ved_dynamic_telemetry,
    load_ved_static_metadata,
    register_ml_model_in_db,
    train_and_evaluate_ved_model,
)
from ml.train_ved_energy_model import LBS_TO_KG, main as cli_main

BACKEND_DIR = Path(__file__).resolve().parents[1]
FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"
STATIC_FIXTURE = FIXTURES_DIR / "ved_sample_static.csv"
TRIPS_FIXTURE = FIXTURES_DIR / "ved_sample_trips.csv"


@pytest.fixture()
def isolated_ml_db_session(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Create an isolated Alembic-migrated SQLite DB in tmp_path (never touches voltpath.db)."""
    db_file = tmp_path / "isolated_ml_registry.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_cfg, "head")

    engine = create_engine_for_url(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    try:
        with TestingSessionLocal() as session:
            yield session
    finally:
        engine.dispose()


def test_load_ved_static_metadata_csv_and_xlsx_openpyxl(tmp_path: Path) -> None:
    """load_ved_static_metadata parses both CSV fixtures and openpyxl .xlsx workbooks."""
    csv_static = load_ved_static_metadata(STATIC_FIXTURE)
    assert list(csv_static["veh_id"]) == [10, 455, 537, 11, 99]
    assert list(csv_static["engine_type"]) == ["EV", "EV", "EV", "PHEV", "ICE"]
    assert csv_static.loc[csv_static["veh_id"] == 10, "curb_weight_kg"].iloc[0] == pytest.approx(
        3500.0 * LBS_TO_KG
    )

    xlsx_path = tmp_path / "VED_Static_Data_PHEV&EV.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(
        [
            "VehId",
            "EngineType",
            "Vehicle Class",
            "Engine Configuration & Displacement",
            "Transmission",
            "Drive Wheels",
            "Generalized_Weight[lb]",
        ]
    )
    ws.append([10, "EV", "Car", "NO DATA", "NO DATA", "FWD", 3500])
    ws.append([455, "EV", "Car", "NO DATA", "NO DATA", "FWD", "NO DATA"])
    ws.append([11, "PHEV", "Car", "4-FI 1.4L", "CVT", "FWD", 3800])
    wb.save(xlsx_path)

    xlsx_static = load_ved_static_metadata(xlsx_path)
    assert len(xlsx_static) == 3
    assert xlsx_static.loc[xlsx_static["veh_id"] == 10, "curb_weight_kg"].iloc[0] == pytest.approx(
        3500.0 * LBS_TO_KG
    )
    assert pd.isna(xlsx_static.loc[xlsx_static["veh_id"] == 455, "curb_weight_kg"].iloc[0])


def test_load_ved_static_metadata_rejects_missing_headers(tmp_path: Path) -> None:
    """Missing EngineType or Generalized_Weight[lb] headers must raise ValueError."""
    bad_static = tmp_path / "bad_static.csv"
    bad_static.write_text("VehId,Vehicle Class\n10,Car\n", encoding="utf-8")

    with pytest.raises(ValueError, match="EngineType"):
        load_ved_static_metadata(bad_static)


def test_ingest_ved_dynamic_telemetry_excludes_ice_and_phev_by_default() -> None:
    """Default pure-EV ingestion retains only EngineType == 'EV' trips (excludes PHEV & ICE)."""
    static_df = load_ved_static_metadata(STATIC_FIXTURE)
    ev_trips = ingest_ved_dynamic_telemetry([TRIPS_FIXTURE], static_df=static_df)

    assert len(ev_trips) == 18
    assert set(ev_trips["veh_id"].unique()) == {10, 455, 537}
    assert set(ev_trips["engine_type"].unique()) == {"EV"}
    assert 11 not in set(ev_trips["veh_id"])
    assert 99 not in set(ev_trips["veh_id"])

    assert (ev_trips["distance_km"] >= 0.5).all()
    assert (ev_trips["trip_kwh"] > 0.01).all()
    assert ((ev_trips["wh_per_km"] >= 10.0) & (ev_trips["wh_per_km"] <= 1000.0)).all()

    # Trip 103 specifies Air Conditioning Power[kW]=1.6 while Air Conditioning Power[Watts]=NO DATA.
    trip_103 = ev_trips.loc[ev_trips["trip_id"] == 103].iloc[0]
    assert trip_103["hvac_kw"] == pytest.approx(1.6)

    # Explicit PHEV opt-in includes VehId=11 (PHEV) while still excluding VehId=99 (ICE).
    phev_trips = ingest_ved_dynamic_telemetry(
        [TRIPS_FIXTURE], static_df=static_df, include_phev=True
    )
    assert len(phev_trips) == 19
    assert 11 in set(phev_trips["veh_id"])
    assert 99 not in set(phev_trips["veh_id"])


def test_ingest_ved_dynamic_telemetry_skips_anomalous_gaps_and_rejects_bad_headers(
    tmp_path: Path,
) -> None:
    """Verify gap filtering (> 60s skipped) and missing-header ValueError enforcement."""
    bad_csv = tmp_path / "missing_temp.csv"
    bad_csv.write_text(
        "VehId,Trip,Timestamp(ms),Vehicle Speed[km/h],HV Battery Current[A],HV Battery Voltage[V]\n"
        "10,1,0,40,-20,360\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match=r"Outside Air Temperature\[DegC\]"):
        ingest_ved_dynamic_telemetry([bad_csv])

    # Create a trip with a 120s gap (> 60s threshold) plus valid 30s intervals.
    gap_csv = tmp_path / "gap_trip.csv"
    gap_csv.write_text(
        "VehId,Trip,Timestamp(ms),Vehicle Speed[km/h],Outside Air Temperature[DegC],"
        "HV Battery Current[A],HV Battery Voltage[V]\n"
        "10,701,0,60.0,20.0,-30.0,360.0\n"
        "10,701,30000,60.0,20.0,-30.0,360.0\n"
        "10,701,150000,60.0,20.0,-30.0,360.0\n"
        "10,701,180000,60.0,20.0,-30.0,360.0\n",
        encoding="utf-8",
    )
    static_df = load_ved_static_metadata(STATIC_FIXTURE)
    trips = ingest_ved_dynamic_telemetry([gap_csv], static_df=static_df)
    assert len(trips) == 1
    # Only the two 30s intervals (60s total = 1/60 hr at 60 km/h = 1.0 km) are integrated;
    # the 120s gap is excluded.
    assert trips.iloc[0]["distance_km"] == pytest.approx(1.0)
    assert trips.iloc[0]["trip_kwh"] == pytest.approx(10.8 / 60.0)


def test_train_and_evaluate_group_shuffle_split_and_single_vehicle_fallback(
    tmp_path: Path,
) -> None:
    """Verify GroupShuffleSplit by VehId (>= 2 vehicles), artifact output, and 1-vehicle fallback."""
    static_df = load_ved_static_metadata(STATIC_FIXTURE)
    trips_df = ingest_ved_dynamic_telemetry([TRIPS_FIXTURE], static_df=static_df)

    artifact_dir = tmp_path / "artifacts"
    result = train_and_evaluate_ved_model(
        trips_df=trips_df,
        output_dir=artifact_dir,
        version="ved-fixture-test-v1",
        dataset_origin="synthetic_test_fixture",
        source_files=["ved_sample_static.csv", "ved_sample_trips.csv"],
    )

    metrics = result.real_validation_metrics
    assert result.dataset_origin == "synthetic_test_fixture"
    assert result.split_strategy == "group_shuffle_split_by_veh_id"
    assert metrics["vehicle_count"] == 3
    assert metrics["sample_count"] == 18
    assert metrics["train_sample_count"] + metrics["test_sample_count"] == 18
    assert set(metrics["train_veh_ids"]).isdisjoint(set(metrics["test_veh_ids"]))

    for key in ("mae_kwh", "rmse_kwh", "r2_kwh", "mae_wh_per_km", "rmse_wh_per_km", "r2_wh_per_km"):
        assert isinstance(metrics[key], float)
        assert math.isfinite(metrics[key])

    assert result.artifact_path.exists()
    assert result.metadata_path.exists()

    loaded_pipeline = joblib.load(result.artifact_path)
    sample_X = trips_df.loc[:2, list(FEATURE_COLUMNS)]
    preds = loaded_pipeline.predict(sample_X)
    assert len(preds) == 3
    assert all(math.isfinite(float(val)) for val in preds)

    meta_json = json.loads(result.metadata_path.read_text(encoding="utf-8"))
    assert meta_json["dataset_origin"] == "synthetic_test_fixture"
    assert meta_json["covered_categories"] == VED_COVERED_CATEGORIES == ["car"]
    assert meta_json["covered_profiles"] == VED_COVERED_PROFILES
    assert "Apache-2.0" in meta_json["training_dataset_license"]
    assert "eVED" in meta_json["training_dataset_license"]
    assert "Bitbucket" in meta_json["training_dataset_license"]
    assert "Nissan" in meta_json["limitations_disclosure"]
    assert len(VED_DATASET_LICENSE) <= 512
    assert VED_DATASET_NAME
    assert VED_LIMITATIONS_DISCLOSURE

    # 1-vehicle fallback test (requires >= 10 trips for a single VehId)
    single_veh_trips = pd.concat(
        [trips_df.loc[trips_df["veh_id"] == 10], trips_df.loc[trips_df["veh_id"] == 10]],
        ignore_index=True,
    )
    single_result = train_and_evaluate_ved_model(
        trips_df=single_veh_trips,
        output_dir=artifact_dir,
        version="ved-fixture-single-v1",
        dataset_origin="synthetic_test_fixture",
    )
    assert single_result.split_strategy == "trip_level_single_vehicle_only (no unseen-vehicle generalization)"
    assert any("unseen vehicles" in msg for msg in single_result.split_limitations)

    with pytest.raises(ValueError, match="At least 10 valid trips"):
        train_and_evaluate_ved_model(
            trips_df=trips_df.iloc[:5],
            output_dir=artifact_dir,
            version="ved-too-small",
            dataset_origin="synthetic_test_fixture",
        )


def test_register_ml_model_production_guard_and_isolated_db_persistence(
    tmp_path: Path,
    isolated_ml_db_session,
) -> None:
    """Production guard blocks synthetic fixtures unless allow_fixture_for_test=True in test DB."""
    static_df = load_ved_static_metadata(STATIC_FIXTURE)
    trips_df = ingest_ved_dynamic_telemetry([TRIPS_FIXTURE], static_df=static_df)

    result_v1 = train_and_evaluate_ved_model(
        trips_df=trips_df,
        output_dir=tmp_path / "artifacts",
        version="ved-fixture-db-v1",
        dataset_origin="synthetic_test_fixture",
        source_files=["ved_sample_static.csv", "ved_sample_trips.csv"],
    )

    with pytest.raises(ValueError, match="Synthetic test fixtures cannot be registered"):
        register_ml_model_in_db(isolated_ml_db_session, result_v1)

    assert isolated_ml_db_session.scalar(sa.select(sa.func.count()).select_from(MLModel)) == 0

    registered_v1 = register_ml_model_in_db(
        isolated_ml_db_session,
        result_v1,
        activate=True,
        allow_fixture_for_test=True,
    )
    assert registered_v1.is_active is True
    assert registered_v1.version == "ved-fixture-db-v1"
    assert registered_v1.covered_categories == ["car"]
    assert registered_v1.real_validation_metrics["dataset_origin"] == "synthetic_test_fixture"
    assert registered_v1.real_validation_metrics["split_strategy"] == "group_shuffle_split_by_veh_id"

    result_v2 = train_and_evaluate_ved_model(
        trips_df=trips_df,
        output_dir=tmp_path / "artifacts",
        version="ved-fixture-db-v2",
        dataset_origin="synthetic_test_fixture",
    )
    registered_v2 = register_ml_model_in_db(
        isolated_ml_db_session,
        result_v2,
        activate=True,
        allow_fixture_for_test=True,
    )
    isolated_ml_db_session.refresh(registered_v1)
    assert registered_v1.is_active is False
    assert registered_v2.is_active is True


def test_cli_exports_artifacts_and_enforces_guard_on_register_db(tmp_path: Path) -> None:
    """CLI exports artifacts cleanly and blocks --register-db for synthetic_test_fixture."""
    out_dir = tmp_path / "cli_artifacts"
    exit_code = cli_main(
        [
            "--dynamic-csv",
            str(TRIPS_FIXTURE),
            "--static-file",
            str(STATIC_FIXTURE),
            "--dataset-origin",
            "synthetic_test_fixture",
            "--version",
            "cli-fixture-v1",
            "--output-dir",
            str(out_dir),
        ]
    )
    assert exit_code == 0
    assert (out_dir / "cli-fixture-v1.joblib").exists()
    assert (out_dir / "cli-fixture-v1_metadata.json").exists()

    with pytest.raises(ValueError, match="Synthetic test fixtures cannot be registered"):
        cli_main(
            [
                "--dynamic-csv",
                str(TRIPS_FIXTURE),
                "--static-file",
                str(STATIC_FIXTURE),
                "--dataset-origin",
                "synthetic_test_fixture",
                "--version",
                "cli-fixture-blocked",
                "--output-dir",
                str(out_dir),
                "--register-db",
            ]
        )
