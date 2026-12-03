"""Integration tests for VoltPath empirical ML API (/ml, /models) and /range ml_empirical mode.

IMPORTANT PROVENANCE NOTICE:
Tests that train a model use ``tests/fixtures/ved_sample_static.csv`` and
``tests/fixtures/ved_sample_trips.csv`` (``dataset_origin="synthetic_test_fixture"``)
strictly inside isolated ``tmp_path`` SQLite databases via ``allow_fixture_for_test=True``.
They verify pipeline, coverage-gate, and fallback behavior only and never touch
production ``backend/voltpath.db``.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import joblib
import pytest
from sklearn.dummy import DummyRegressor
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.ml_model import MLModel
from app.models.vehicle import VEHICLE_CATEGORIES, Vehicle
from app.schemas.predict import RangePredictRequest
from app.seeds import seed_ev_catalog
from app.services.battery_estimator import estimate_battery_and_range
from ml import (
    VED_COVERED_PROFILES,
    VED_DATASET_LICENSE,
    VED_DATASET_NAME,
    VED_LIMITATIONS_DISCLOSURE,
    ingest_ved_dynamic_telemetry,
    load_ved_static_metadata,
    register_ml_model_in_db,
    train_and_evaluate_ved_model,
)

BACKEND_DIR = Path(__file__).resolve().parents[1]
FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"
STATIC_FIXTURE = FIXTURES_DIR / "ved_sample_static.csv"
TRIPS_FIXTURE = FIXTURES_DIR / "ved_sample_trips.csv"


class _NonFinitePredictor:
    """Picklable top-level predictor returning a configurable non-finite float for fallback tests."""

    def __init__(self, value: float) -> None:
        self.value = value

    def predict(self, X: Any) -> list[float]:
        return [self.value for _ in range(len(X))]


@pytest.fixture()
def ml_predict_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated, seeded SQLite DB in tmp_path and FastAPI TestClient."""
    db_file = tmp_path / "test_ml_predict_api.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_cfg, "head")

    engine = create_engine_for_url(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with TestingSessionLocal() as seed_session:
        seed_ev_catalog(seed_session)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestingSessionLocal, tmp_path
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def _find_vehicle(session_factory, *, make: str, model: str) -> Vehicle:
    with session_factory() as db:
        vehicle = db.scalar(
            select(Vehicle).where(Vehicle.make == make, Vehicle.model == model)
        )
        assert vehicle is not None, f"Expected seeded vehicle {make} {model}"
        return vehicle


def _insert_vehicle(
    session_factory,
    *,
    make: str,
    model: str,
    variant: str | None = None,
    model_year: int | None = 2013,
    category: str = "car",
    battery_capacity_kwh: float | None = 24.0,
    usable_battery_kwh: float | None = 21.3,
    curb_weight_kg: float | None = 1521.0,
) -> Vehicle:
    with session_factory() as db:
        vehicle = Vehicle(
            make=make,
            model=model,
            variant=variant,
            model_year=model_year,
            market_country="US",
            category=category,
            battery_capacity_kwh=battery_capacity_kwh,
            usable_battery_kwh=usable_battery_kwh,
            claimed_range_km=121.0,
            range_test_cycle="EPA",
            motor_power_kw=80.0,
            curb_weight_kg=curb_weight_kg,
            model_3d_category=category,
            is_generic_3d_fallback=True,
        )
        db.add(vehicle)
        db.commit()
        db.refresh(vehicle)
        return vehicle


def _train_and_register_fixture_model(
    session_factory,
    tmp_path: Path,
    *,
    version: str = "ved-fixture-api-v1",
):
    static_df = load_ved_static_metadata(STATIC_FIXTURE)
    trips_df = ingest_ved_dynamic_telemetry([TRIPS_FIXTURE], static_df=static_df)
    result = train_and_evaluate_ved_model(
        trips_df=trips_df,
        output_dir=tmp_path / "ml_artifacts",
        version=version,
        dataset_origin="synthetic_test_fixture",
        source_files=["ved_sample_static.csv", "ved_sample_trips.csv"],
    )
    with session_factory() as db:
        model = register_ml_model_in_db(
            db,
            result,
            activate=True,
            allow_fixture_for_test=True,
        )
        return result, model


def test_empty_model_registry_listing_and_ml_fallback(ml_predict_api_env) -> None:
    """When ml_models is empty, /models returns 200 empty state and /ml + /range fall back to Physics."""
    client, TestingSessionLocal, _ = ml_predict_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")

    models_resp = client.get("/api/v1/predict/models")
    assert models_resp.status_code == 200, models_resp.text
    assert "VoltPath AI" not in models_resp.text
    models_data = models_resp.json()
    assert models_data["total"] == 0
    assert models_data["models"] == []
    assert models_data["active_model"] is None
    assert "No empirical ML models" in models_data["disclosure_notice"]
    assert "physics_model" in models_data["disclosure_notice"]

    ml_resp = client.post(
        "/api/v1/predict/ml",
        json={
            "vehicle_id": nexon.id,
            "distance_km": 60.0,
            "speed_kmh": 65.0,
            "ambient_temp_c": 28.0,
            "ac_hvac_enabled": True,
        },
    )
    assert ml_resp.status_code == 200, ml_resp.text
    assert "VoltPath AI" not in ml_resp.text
    ml_data = ml_resp.json()
    assert ml_data["requested_mode"] == "ml_empirical"
    assert ml_data["ml_used"] is False
    assert ml_data["fallback_triggered"] is True
    assert ml_data["calculation_method"] == "physics"
    assert ml_data["provenance_label"] == "estimated — physics_model"
    assert ml_data["model_info"] is None
    assert ml_data["physics_factor_breakdown"] is not None
    assert math.isfinite(ml_data["predicted_kwh"]) and ml_data["predicted_kwh"] > 0.0
    assert math.isfinite(ml_data["wh_per_km"]) and ml_data["wh_per_km"] > 0.0
    assert "no active" in ml_data["fallback_reason"].lower()

    range_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": nexon.id,
            "distance_km": 60.0,
            "speed_kmh": 65.0,
            "prediction_mode": "ml_empirical",
        },
    )
    assert range_resp.status_code == 200, range_resp.text
    range_data = range_resp.json()
    assert range_data["calculation_method"] == "physics"
    assert range_data["provenance_label"] == "estimated — physics_model"
    assert range_data["fallback_triggered"] is True
    assert range_data["model_version"] is None
    assert range_data["factor_breakdown"] is not None


def test_registered_ved_model_covered_profile_vs_uncovered_cars_and_all_seven_categories(
    ml_predict_api_env,
) -> None:
    """Verify ML inference on 2013 Nissan Leaf and strict Physics fallback for uncovered cars & 7 categories."""
    client, TestingSessionLocal, tmp_path = ml_predict_api_env
    result, _ = _train_and_register_fixture_model(TestingSessionLocal, tmp_path)

    # 1. /models registry output & active_only filtering
    models_resp = client.get("/api/v1/predict/models")
    assert models_resp.status_code == 200, models_resp.text
    assert "VoltPath AI" not in models_resp.text
    models_data = models_resp.json()
    assert models_data["total"] == 1
    assert models_data["active_model"] is not None
    active = models_data["active_model"]
    assert active["version"] == result.version
    assert active["is_active"] is True
    assert active["covered_categories"] == ["car"]
    assert active["real_validation_metrics"]["dataset_origin"] == "synthetic_test_fixture"
    assert active["real_validation_metrics"]["vehicle_count"] == 3
    assert active["real_validation_metrics"]["split_strategy"] == "group_shuffle_split_by_veh_id"
    assert "Apache-2.0" in active["training_dataset_license"]
    assert "eVED" in active["training_dataset_license"]

    active_only_resp = client.get("/api/v1/predict/models?active_only=true")
    assert active_only_resp.status_code == 200
    assert active_only_resp.json()["total"] == 1

    # 2. Covered profile: 2013 Nissan Leaf pure EV
    leaf_2013 = _insert_vehicle(
        TestingSessionLocal,
        make="Nissan",
        model="Leaf",
        variant="SV (24 kWh)",
        model_year=2013,
        category="car",
        curb_weight_kg=1521.0,
    )
    leaf_resp = client.post(
        "/api/v1/predict/ml",
        json={
            "vehicle_id": leaf_2013.id,
            "distance_km": 35.0,
            "speed_kmh": 55.0,
            "ambient_temp_c": 20.0,
            "ac_hvac_enabled": True,
        },
    )
    assert leaf_resp.status_code == 200, leaf_resp.text
    assert "VoltPath AI" not in leaf_resp.text
    leaf_data = leaf_resp.json()
    assert leaf_data["ml_used"] is True
    assert leaf_data["fallback_triggered"] is False
    assert leaf_data["fallback_reason"] is None
    assert leaf_data["calculation_method"] == "ml_empirical"
    assert leaf_data["provenance_label"] == "estimated — ml_model"
    assert leaf_data["physics_factor_breakdown"] is None
    assert leaf_data["model_info"]["version"] == result.version
    assert math.isfinite(leaf_data["wh_per_km"]) and leaf_data["wh_per_km"] > 0.0
    assert math.isfinite(leaf_data["predicted_kwh"]) and leaf_data["predicted_kwh"] > 0.0
    assert leaf_data["predicted_kwh"] == pytest.approx(
        round((leaf_data["wh_per_km"] * 35.0) / 1000.0, 4),
        abs=1e-4,
    )
    assert "2013 Nissan Leaf" in leaf_data["coverage_disclosure"]

    # 2b. Covered 2013 Leaf with null curb_weight_kg logs baseline assumption without mutating DB
    leaf_null_weight = _insert_vehicle(
        TestingSessionLocal,
        make="Nissan",
        model="Leaf",
        variant="S (24 kWh)",
        model_year=2013,
        category="car",
        curb_weight_kg=None,
    )
    leaf_null_resp = client.post(
        "/api/v1/predict/ml",
        json={"vehicle_id": leaf_null_weight.id, "distance_km": 25.0, "speed_kmh": 50.0},
    )
    assert leaf_null_resp.status_code == 200
    leaf_null_data = leaf_null_resp.json()
    assert leaf_null_data["ml_used"] is True
    assert [a["field_name"] for a in leaf_null_data["assumptions_used"]] == ["curb_weight_kg"]

    # 2c. Nissan Leaf with wrong model_year (2024) or unknown model_year (None) MUST fall back to Physics
    for non_2013_year in (2024, None):
        leaf_other_year = _insert_vehicle(
            TestingSessionLocal,
            make="Nissan",
            model="Leaf",
            variant="SV Plus",
            model_year=non_2013_year,
            category="car",
        )
        other_resp = client.post(
            "/api/v1/predict/ml",
            json={"vehicle_id": leaf_other_year.id, "distance_km": 40.0, "speed_kmh": 60.0},
        )
        assert other_resp.status_code == 200
        other_data = other_resp.json()
        assert other_data["ml_used"] is False
        assert other_data["fallback_triggered"] is True
        assert other_data["calculation_method"] == "physics"
        assert other_data["provenance_label"] == "estimated — physics_model"
        assert other_data["physics_factor_breakdown"] is not None
        assert "2013 Nissan Leaf" in other_data["fallback_reason"]

    # 3. Uncovered global car profiles (Nexon.ev, IONIQ 5, Tesla Model 3) MUST fall back to Physics
    for make, model in (
        ("Tata Motors", "Nexon.ev"),
        ("Hyundai", "IONIQ 5"),
        ("Tesla", "Model 3"),
    ):
        car = _find_vehicle(TestingSessionLocal, make=make, model=model)
        car_resp = client.post(
            "/api/v1/predict/ml",
            json={"vehicle_id": car.id, "distance_km": 50.0, "speed_kmh": 70.0},
        )
        assert car_resp.status_code == 200, car_resp.text
        assert "VoltPath AI" not in car_resp.text
        car_data = car_resp.json()
        assert car_data["ml_used"] is False
        assert car_data["fallback_triggered"] is True
        assert car_data["calculation_method"] == "physics"
        assert car_data["provenance_label"] == "estimated — physics_model"
        assert car_data["physics_factor_breakdown"] is not None
        assert car_data["model_info"]["version"] == result.version
        assert "2013 Nissan Leaf" in car_data["fallback_reason"]
        assert "2013 Nissan Leaf" in car_data["coverage_disclosure"]

    # 4. All 7 unsupported vehicle categories MUST fall back to Physics with explicit category disclosure
    non_car_categories = [c for c in VEHICLE_CATEGORIES if c != "car"]
    assert len(non_car_categories) == 7

    with TestingSessionLocal() as db:
        for category in non_car_categories:
            vehicle = db.scalar(select(Vehicle).where(Vehicle.category == category).limit(1))
            assert vehicle is not None, f"Missing seeded vehicle for category {category}"

            resp = client.post(
                "/api/v1/predict/ml",
                json={"vehicle_id": vehicle.id, "distance_km": 40.0, "speed_kmh": 45.0},
            )
            assert resp.status_code == 200, resp.text
            assert "VoltPath AI" not in resp.text
            data = resp.json()
            assert data["vehicle_category"] == category
            assert data["ml_used"] is False
            assert data["fallback_triggered"] is True
            assert data["calculation_method"] == "physics"
            assert data["provenance_label"] == "estimated — physics_model"
            assert data["physics_factor_breakdown"] is not None
            assert category in data["fallback_reason"]
            assert category in data["coverage_disclosure"]


def test_range_endpoint_ml_empirical_mode_covered_and_fallback(ml_predict_api_env) -> None:
    """/predict/range supports prediction_mode='ml_empirical' cleanly for both ML and Physics fallback."""
    client, TestingSessionLocal, tmp_path = ml_predict_api_env
    result, _ = _train_and_register_fixture_model(TestingSessionLocal, tmp_path)

    leaf_2013 = _insert_vehicle(
        TestingSessionLocal,
        make="Nissan",
        model="Leaf",
        variant="SV (24 kWh)",
        model_year=2013,
        category="car",
        battery_capacity_kwh=24.0,
        usable_battery_kwh=21.3,
        curb_weight_kg=1521.0,
    )
    ather = _find_vehicle(TestingSessionLocal, make="Ather", model="450X")

    # 1. Single-leg covered Nissan Leaf 2013 -> ml_empirical, factor_breakdown is None
    single_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": leaf_2013.id,
            "distance_km": 30.0,
            "speed_kmh": 55.0,
            "starting_soc_percent": 85.0,
            "round_trip": False,
            "prediction_mode": "ml_empirical",
        },
    )
    assert single_resp.status_code == 200, single_resp.text
    single = single_resp.json()
    assert single["calculation_method"] == "ml_empirical"
    assert single["provenance_label"] == "estimated — ml_model"
    assert single["factor_breakdown"] is None
    assert single["legs"][0]["factor_breakdown"] is None
    assert single["fallback_triggered"] is False
    assert single["fallback_reason"] is None
    assert single["model_version"] == result.version
    assert single["usable_battery_kwh_used"] == pytest.approx(21.3)
    assert single["battery_consumed_percent"] > 0.0
    assert 0.0 <= single["remaining_soc_percent"] < 85.0
    assert single["remaining_range_km"] > 0.0

    # 2. Round-trip covered Nissan Leaf 2013
    rt_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": leaf_2013.id,
            "distance_km": 25.0,
            "speed_kmh": 50.0,
            "starting_soc_percent": 90.0,
            "round_trip": True,
            "prediction_mode": "ml_empirical",
        },
    )
    assert rt_resp.status_code == 200, rt_resp.text
    rt = rt_resp.json()
    assert rt["round_trip"] is True
    assert rt["total_distance_km"] == pytest.approx(50.0)
    assert len(rt["legs"]) == 2
    assert rt["calculation_method"] == "ml_empirical"
    assert rt["provenance_label"] == "estimated — ml_model"
    assert rt["factor_breakdown"] is None
    assert rt["legs"][0]["factor_breakdown"] is None
    assert rt["legs"][1]["factor_breakdown"] is None
    assert rt["fallback_triggered"] is False
    assert rt["predicted_kwh"] == pytest.approx(
        rt["legs"][0]["predicted_kwh"] + rt["legs"][1]["predicted_kwh"],
        abs=1e-4,
    )

    # 3. Uncovered two_wheeler with prediction_mode='ml_empirical' -> Physics fallback with breakdown
    tw_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": ather.id,
            "distance_km": 20.0,
            "speed_kmh": 40.0,
            "starting_soc_percent": 80.0,
            "round_trip": True,
            "prediction_mode": "ml_empirical",
        },
    )
    assert tw_resp.status_code == 200, tw_resp.text
    tw = tw_resp.json()
    assert tw["fallback_triggered"] is True
    assert tw["calculation_method"] == "physics"
    assert tw["provenance_label"] == "estimated — physics_model"
    assert tw["factor_breakdown"] is not None
    assert tw["legs"][0]["factor_breakdown"] is not None
    assert tw["legs"][1]["factor_breakdown"] is not None
    assert "two_wheeler" in tw["fallback_reason"]
    assert tw["remaining_soc_percent"] is not None
    assert tw["remaining_range_km"] is not None

    # 4. Direct service call with db=None in ml_empirical mode falls back cleanly
    direct = estimate_battery_and_range(
        leaf_2013,
        RangePredictRequest(
            vehicle_id=leaf_2013.id,
            distance_km=20.0,
            speed_kmh=50.0,
            prediction_mode="ml_empirical",
        ),
        db=None,
    )
    assert direct.fallback_triggered is True
    assert direct.calculation_method == "physics"
    assert direct.factor_breakdown is not None


def test_ml_no_50_wh_floor_and_invalid_output_or_missing_artifact_fallback(
    ml_predict_api_env,
) -> None:
    """Verify no artificial 50 Wh/km floor, fallback on <=0/NaN/Inf output, missing disk artifact, and powertrain gate."""
    client, TestingSessionLocal, tmp_path = ml_predict_api_env
    leaf_2013 = _insert_vehicle(
        TestingSessionLocal,
        make="Nissan",
        model="Leaf",
        variant="SV",
        model_year=2013,
        category="car",
    )

    def _register_custom_model(
        *,
        version: str,
        estimator: Any | None,
        write_file: bool = True,
        covered_profiles: dict[str, Any] | None = None,
    ) -> Path:
        artifact_path = tmp_path / f"{version}.joblib"
        if write_file and estimator is not None:
            if isinstance(estimator, DummyRegressor):
                estimator.fit([[1.0, 1.0, 1.0, 1.0, 0.0]], [float(estimator.constant)])
            joblib.dump(estimator, artifact_path)

        with TestingSessionLocal() as db:
            db.query(MLModel).update({MLModel.is_active: False})
            record = MLModel(
                version=version,
                algorithm="DummyTestRegressor",
                training_dataset_name=VED_DATASET_NAME,
                training_dataset_license=VED_DATASET_LICENSE,
                covered_categories=["car"],
                real_validation_metrics={
                    "dataset_origin": "synthetic_test_fixture",
                    "split_strategy": "test_only",
                    "covered_profiles": covered_profiles
                    if covered_profiles is not None
                    else dict(VED_COVERED_PROFILES),
                },
                limitations_disclosure=VED_LIMITATIONS_DISCLOSURE,
                artifact_path=artifact_path.as_posix(),
                is_active=True,
            )
            db.add(record)
            db.commit()
        return artifact_path

    # 1. Sub-50 positive output (24.5 Wh/km) must NOT be clamped to 50 Wh/km
    _register_custom_model(
        version="dummy-low-positive",
        estimator=DummyRegressor(strategy="constant", constant=24.5),
    )
    low_resp = client.post(
        "/api/v1/predict/ml",
        json={"vehicle_id": leaf_2013.id, "distance_km": 40.0, "speed_kmh": 50.0},
    )
    assert low_resp.status_code == 200
    low_data = low_resp.json()
    assert low_data["ml_used"] is True
    assert low_data["fallback_triggered"] is False
    assert low_data["wh_per_km"] == pytest.approx(24.5)
    assert low_data["predicted_kwh"] == pytest.approx(round(24.5 * 40.0 / 1000.0, 4))

    # 2. Non-positive (0.0, -15.0) and non-finite (NaN, Inf) outputs must fall back to Physics
    for idx, bad_val in enumerate((0.0, -15.0, float("nan"), float("inf"))):
        est: Any = (
            DummyRegressor(strategy="constant", constant=bad_val)
            if math.isfinite(bad_val)
            else _NonFinitePredictor(bad_val)
        )
        _register_custom_model(version=f"dummy-bad-{idx}", estimator=est)
        bad_resp = client.post(
            "/api/v1/predict/ml",
            json={"vehicle_id": leaf_2013.id, "distance_km": 40.0, "speed_kmh": 50.0},
        )
        assert bad_resp.status_code == 200
        bad_data = bad_resp.json()
        assert bad_data["ml_used"] is False
        assert bad_data["fallback_triggered"] is True
        assert bad_data["calculation_method"] == "physics"
        assert bad_data["provenance_label"] == "estimated — physics_model"
        assert bad_data["physics_factor_breakdown"] is not None

    # 3. Missing artifact on disk falls back cleanly to Physics
    _register_custom_model(version="missing-artifact", estimator=None, write_file=False)
    missing_resp = client.post(
        "/api/v1/predict/ml",
        json={"vehicle_id": leaf_2013.id, "distance_km": 40.0, "speed_kmh": 50.0},
    )
    assert missing_resp.status_code == 200
    missing_data = missing_resp.json()
    assert missing_data["ml_used"] is False
    assert missing_data["fallback_triggered"] is True
    assert missing_data["calculation_method"] == "physics"
    assert missing_data["physics_factor_breakdown"] is not None

    # 4. Non-pure-EV powertrain scope falls back to Physics even for Nissan Leaf 2013
    _register_custom_model(
        version="phev-scope-only",
        estimator=DummyRegressor(strategy="constant", constant=180.0),
        covered_profiles={
            **VED_COVERED_PROFILES,
            "powertrain": "phev_only",
        },
    )
    phev_resp = client.post(
        "/api/v1/predict/ml",
        json={"vehicle_id": leaf_2013.id, "distance_km": 40.0, "speed_kmh": 50.0},
    )
    assert phev_resp.status_code == 200
    phev_data = phev_resp.json()
    assert phev_data["ml_used"] is False
    assert phev_data["fallback_triggered"] is True
    assert phev_data["calculation_method"] == "physics"


def test_ml_predict_404_and_validation_errors(ml_predict_api_env) -> None:
    """Nonexistent vehicle_id returns 404 and invalid payloads return 422."""
    client, TestingSessionLocal, _ = ml_predict_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")

    assert (
        client.post(
            "/api/v1/predict/ml",
            json={"vehicle_id": 999999, "distance_km": 50.0, "speed_kmh": 60.0},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/v1/predict/ml",
            json={"vehicle_id": nexon.id, "distance_km": -5.0, "speed_kmh": 60.0},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/predict/range",
            json={
                "vehicle_id": nexon.id,
                "distance_km": 50.0,
                "speed_kmh": 60.0,
                "prediction_mode": "invalid_mode",
            },
        ).status_code
        == 422
    )
