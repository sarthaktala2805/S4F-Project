"""Unit and FastAPI integration tests for physics energy calculator and battery/range estimator."""

from __future__ import annotations

import math
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.vehicle import VEHICLE_CATEGORIES, Vehicle
from app.schemas.predict import EnergyFactorBreakdown, PhysicsPredictRequest
from app.seeds import seed_ev_catalog
from app.services.energy_physics import CATEGORY_PHYSICS_BASELINES, calculate_physics_energy

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture()
def predict_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated, seeded SQLite DB and FastAPI TestClient."""
    db_file = tmp_path / "test_predict_api.db"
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
            yield client, TestingSessionLocal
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


def _breakdown_sum(breakdown: dict[str, float] | EnergyFactorBreakdown) -> float:
    if isinstance(breakdown, EnergyFactorBreakdown):
        data = breakdown.model_dump()
    else:
        data = breakdown
    return round(
        data["aero_drag_kwh"]
        + data["rolling_resistance_kwh"]
        + data["grade_climb_kwh"]
        + data["regen_recovery_kwh"]
        + data["drivetrain_loss_kwh"]
        + data["hvac_aux_kwh"]
        + data["ambient_temp_adjustment_kwh"],
        4,
    )


def test_category_baselines_cover_all_eight_categories_and_run_cleanly(predict_api_env) -> None:
    _, TestingSessionLocal = predict_api_env
    assert set(CATEGORY_PHYSICS_BASELINES.keys()) == set(VEHICLE_CATEGORIES)

    with TestingSessionLocal() as db:
        vehicles = list(db.scalars(select(Vehicle)).all())
        assert len(vehicles) >= 16
        for vehicle in vehicles:
            result = calculate_physics_energy(
                vehicle,
                PhysicsPredictRequest(
                    vehicle_id=vehicle.id,
                    distance_km=50.0,
                    speed_kmh=55.0,
                ),
            )
            assert result.calculation_method == "physics"
            assert result.provenance_label == "estimated — physics_model"
            assert math.isfinite(result.predicted_kwh) and result.predicted_kwh > 0.0
            assert math.isfinite(result.wh_per_km) and result.wh_per_km > 0.0
            assert _breakdown_sum(result.factor_breakdown) == pytest.approx(
                result.predicted_kwh, abs=1e-4
            )


def test_physics_endpoint_labeling_breakdown_and_null_spec_disclosures(predict_api_env) -> None:
    client, TestingSessionLocal = predict_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    ather = _find_vehicle(TestingSessionLocal, make="Ather", model="450X")

    assert nexon.curb_weight_kg is None
    assert nexon.drag_coefficient is None
    assert nexon.frontal_area_m2 is None

    nexon_resp = client.post(
        "/api/v1/predict/physics",
        json={
            "vehicle_id": nexon.id,
            "distance_km": 100.0,
            "speed_kmh": 60.0,
            "ambient_temp_c": 25.0,
            "road_condition": "dry",
            "elevation_gain_m": 0.0,
            "elevation_loss_m": 0.0,
            "payload_kg": 150.0,
            "ac_hvac_enabled": True,
        },
    )
    assert nexon_resp.status_code == 200, nexon_resp.text
    assert "VoltPath AI" not in nexon_resp.text
    data = nexon_resp.json()

    assert data["vehicle_id"] == nexon.id
    assert data["vehicle_category"] == "car"
    assert data["calculation_method"] == "physics"
    assert data["provenance_label"] == "estimated — physics_model"
    assert math.isfinite(data["predicted_kwh"]) and data["predicted_kwh"] > 0.0
    assert math.isfinite(data["wh_per_km"]) and data["wh_per_km"] > 0.0
    assert data["trip_duration_hours"] == pytest.approx(100.0 / 60.0, abs=1e-4)
    assert _breakdown_sum(data["factor_breakdown"]) == pytest.approx(
        data["predicted_kwh"], abs=1e-4
    )

    assumed_fields = {item["field_name"]: item for item in data["assumptions_used"]}
    assert set(assumed_fields.keys()) == {
        "curb_weight_kg",
        "drag_coefficient",
        "frontal_area_m2",
    }
    assert assumed_fields["curb_weight_kg"]["unit"] == "kg"
    assert assumed_fields["drag_coefficient"]["unit"] is None
    assert assumed_fields["frontal_area_m2"]["unit"] == "m²"

    # Ather 450X has verified curb_weight_kg=111.6 in DB, only Cd & frontal area are null
    assert ather.curb_weight_kg == pytest.approx(111.6)
    assert ather.drag_coefficient is None
    assert ather.frontal_area_m2 is None

    ather_resp = client.post(
        "/api/v1/predict/physics",
        json={
            "vehicle_id": ather.id,
            "distance_km": 40.0,
            "speed_kmh": 40.0,
            "ac_hvac_enabled": True,
        },
    )
    assert ather_resp.status_code == 200, ather_resp.text
    ather_data = ather_resp.json()
    ather_assumed_fields = {item["field_name"] for item in ather_data["assumptions_used"]}
    assert ather_assumed_fields == {"drag_coefficient", "frontal_area_m2"}
    assert "no enclosed cabin AC/HVAC" in ather_data["limitations_notice"]

    # Verify DB rows remained untouched (null specs stay null)
    nexon_after = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    ather_after = _find_vehicle(TestingSessionLocal, make="Ather", model="450X")
    assert nexon_after.curb_weight_kg is None
    assert nexon_after.drag_coefficient is None
    assert nexon_after.frontal_area_m2 is None
    assert ather_after.drag_coefficient is None
    assert ather_after.frontal_area_m2 is None


def test_physics_boundary_equations_speed_grade_payload_hvac_temp_and_road(predict_api_env) -> None:
    client, TestingSessionLocal = predict_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    bus = _find_vehicle(TestingSessionLocal, make="BYD", model="K9M")
    ather = _find_vehicle(TestingSessionLocal, make="Ather", model="450X")

    def post_physics(**overrides):
        body = {
            "vehicle_id": nexon.id,
            "distance_km": 100.0,
            "speed_kmh": 60.0,
            "ambient_temp_c": 22.0,
            "road_condition": "dry",
            "elevation_gain_m": 0.0,
            "elevation_loss_m": 0.0,
            "payload_kg": 0.0,
            "ac_hvac_enabled": True,
        }
        body.update(overrides)
        resp = client.post("/api/v1/predict/physics", json=body)
        assert resp.status_code == 200, resp.text
        return resp.json()

    # 1. Speed impact on aerodynamic drag
    moderate_speed = post_physics(speed_kmh=50.0)
    high_speed = post_physics(speed_kmh=110.0)
    assert high_speed["factor_breakdown"]["aero_drag_kwh"] > (
        moderate_speed["factor_breakdown"]["aero_drag_kwh"] * 4.0
    )

    # 2. Uphill climb vs flat vs downhill regen recovery
    flat = post_physics(elevation_gain_m=0.0, elevation_loss_m=0.0)
    uphill = post_physics(elevation_gain_m=600.0, elevation_loss_m=0.0)
    downhill = post_physics(elevation_gain_m=0.0, elevation_loss_m=600.0)

    assert flat["factor_breakdown"]["grade_climb_kwh"] == 0.0
    assert flat["factor_breakdown"]["regen_recovery_kwh"] == 0.0
    assert uphill["factor_breakdown"]["grade_climb_kwh"] > 0.0
    assert uphill["predicted_kwh"] > flat["predicted_kwh"]
    assert downhill["factor_breakdown"]["regen_recovery_kwh"] < 0.0
    assert downhill["predicted_kwh"] < flat["predicted_kwh"]

    # 3. Payload increase raises rolling resistance and climb work
    light_climb = post_physics(elevation_gain_m=400.0, payload_kg=0.0)
    heavy_climb = post_physics(elevation_gain_m=400.0, payload_kg=400.0)
    assert (
        heavy_climb["factor_breakdown"]["rolling_resistance_kwh"]
        > light_climb["factor_breakdown"]["rolling_resistance_kwh"]
    )
    assert (
        heavy_climb["factor_breakdown"]["grade_climb_kwh"]
        > light_climb["factor_breakdown"]["grade_climb_kwh"]
    )
    assert heavy_climb["predicted_kwh"] > light_climb["predicted_kwh"]

    # 4. AC/HVAC increases hvac_aux_kwh for enclosed-cabin categories (car & bus), not 2W
    car_ac_off = post_physics(ac_hvac_enabled=False, ambient_temp_c=32.0)
    car_ac_on = post_physics(ac_hvac_enabled=True, ambient_temp_c=32.0)
    assert car_ac_on["factor_breakdown"]["hvac_aux_kwh"] > car_ac_off["factor_breakdown"]["hvac_aux_kwh"]

    bus_ac_off = post_physics(vehicle_id=bus.id, ac_hvac_enabled=False, ambient_temp_c=35.0)
    bus_ac_on = post_physics(vehicle_id=bus.id, ac_hvac_enabled=True, ambient_temp_c=35.0)
    assert bus_ac_on["factor_breakdown"]["hvac_aux_kwh"] > bus_ac_off["factor_breakdown"]["hvac_aux_kwh"]

    two_wheeler_ac_off = post_physics(vehicle_id=ather.id, ac_hvac_enabled=False, speed_kmh=40.0)
    two_wheeler_ac_on = post_physics(vehicle_id=ather.id, ac_hvac_enabled=True, speed_kmh=40.0)
    assert (
        two_wheeler_ac_on["factor_breakdown"]["hvac_aux_kwh"]
        == two_wheeler_ac_off["factor_breakdown"]["hvac_aux_kwh"]
    )

    # 5. Ambient temperature extremes (-5 C and 42 C) increase predicted_kwh vs 22 C
    nominal_temp = post_physics(ambient_temp_c=22.0, ac_hvac_enabled=False)
    cold_temp = post_physics(ambient_temp_c=-5.0, ac_hvac_enabled=False)
    hot_temp = post_physics(ambient_temp_c=42.0, ac_hvac_enabled=False)

    assert nominal_temp["factor_breakdown"]["ambient_temp_adjustment_kwh"] == 0.0
    assert cold_temp["factor_breakdown"]["ambient_temp_adjustment_kwh"] > 0.0
    assert hot_temp["factor_breakdown"]["ambient_temp_adjustment_kwh"] > 0.0
    assert cold_temp["predicted_kwh"] > nominal_temp["predicted_kwh"]
    assert hot_temp["predicted_kwh"] > nominal_temp["predicted_kwh"]

    # 6. Road conditions: rough > wet > dry for rolling_resistance_kwh; urban increases energy vs dry
    dry_road = post_physics(road_condition="dry")
    wet_road = post_physics(road_condition="wet")
    rough_road = post_physics(road_condition="rough")
    urban_road = post_physics(road_condition="urban")

    assert (
        rough_road["factor_breakdown"]["rolling_resistance_kwh"]
        > wet_road["factor_breakdown"]["rolling_resistance_kwh"]
        > dry_road["factor_breakdown"]["rolling_resistance_kwh"]
    )
    assert urban_road["predicted_kwh"] > dry_road["predicted_kwh"]

    # 7. Request spec overrides suppress missing-spec baseline assumptions
    overridden = post_physics(
        curb_weight_override_kg=1900.0,
        drag_coefficient_override=0.25,
        frontal_area_override_m2=2.4,
    )
    assert overridden["assumptions_used"] == []


def test_range_endpoint_capacity_sources_round_trip_and_warnings(predict_api_env) -> None:
    client, TestingSessionLocal = predict_api_env
    e_transit = _find_vehicle(TestingSessionLocal, make="Ford", model="E-Transit")
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")
    model3 = _find_vehicle(TestingSessionLocal, make="Tesla", model="Model 3")

    # 1. Verified usable_battery_kwh (Ford E-Transit = 68.0 kWh)
    verified_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": e_transit.id,
            "distance_km": 80.0,
            "speed_kmh": 70.0,
            "starting_soc_percent": 90.0,
            "round_trip": False,
        },
    )
    assert verified_resp.status_code == 200, verified_resp.text
    verified = verified_resp.json()
    assert verified["battery_capacity_source"] == "verified_usable_kwh"
    assert verified["usable_battery_kwh_used"] == pytest.approx(68.0)
    assert verified["battery_consumed_percent"] is not None and verified["battery_consumed_percent"] > 0
    assert verified["remaining_soc_percent"] == pytest.approx(
        round(90.0 - verified["battery_consumed_percent"], 2), abs=0.05
    )
    assert verified["remaining_range_km"] is not None and verified["remaining_range_km"] > 0
    assert verified["low_battery_warning"] is False
    assert verified["insufficient_battery"] is False
    assert verified["provenance_label"] == "estimated — physics_model"

    # 2. Gross capacity only -> derived conservatively (0.92x) with disclosure & warning
    derived_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": nexon.id,
            "distance_km": 60.0,
            "speed_kmh": 60.0,
            "starting_soc_percent": 80.0,
        },
    )
    assert derived_resp.status_code == 200, derived_resp.text
    derived = derived_resp.json()
    assert derived["battery_capacity_source"] == "derived_from_gross_kwh"
    assert derived["usable_battery_kwh_used"] == pytest.approx(round(40.5 * 0.92, 3))
    assumed_names = {item["field_name"] for item in derived["assumptions_used"]}
    assert "usable_battery_kwh" in assumed_names
    assert any("92%" in w for w in derived["warnings"])

    # 3. Missing both usable and gross capacity (Tesla Model 3 RWD in seed) -> honest block
    missing_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": model3.id,
            "distance_km": 100.0,
            "speed_kmh": 80.0,
            "starting_soc_percent": 80.0,
        },
    )
    assert missing_resp.status_code == 200, missing_resp.text
    missing = missing_resp.json()
    assert missing["battery_capacity_source"] == "unavailable_missing_capacity"
    assert missing["usable_battery_kwh_used"] is None
    assert missing["battery_consumed_percent"] is None
    assert missing["remaining_soc_percent"] is None
    assert missing["remaining_range_km"] is None
    assert missing["low_battery_warning"] is False
    assert missing["insufficient_battery"] is False
    assert len(missing["warnings"]) >= 1
    assert missing["predicted_kwh"] > 0.0 and missing["wh_per_km"] > 0.0

    # 3b. User battery override unlocks SoC/range calculation cleanly
    override_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": model3.id,
            "distance_km": 100.0,
            "speed_kmh": 80.0,
            "starting_soc_percent": 80.0,
            "usable_battery_override_kwh": 57.5,
        },
    )
    assert override_resp.status_code == 200, override_resp.text
    override_data = override_resp.json()
    assert override_data["battery_capacity_source"] == "user_override"
    assert override_data["usable_battery_kwh_used"] == pytest.approx(57.5)
    assert override_data["remaining_soc_percent"] is not None
    assert override_data["remaining_range_km"] is not None

    # 4. Round-trip asymmetric elevation reverses gain/loss on return leg
    asym_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": e_transit.id,
            "distance_km": 60.0,
            "speed_kmh": 65.0,
            "elevation_gain_m": 500.0,
            "elevation_loss_m": 150.0,
            "starting_soc_percent": 95.0,
            "round_trip": True,
        },
    )
    assert asym_resp.status_code == 200, asym_resp.text
    asym = asym_resp.json()
    assert asym["round_trip"] is True
    assert asym["total_distance_km"] == pytest.approx(120.0)
    assert len(asym["legs"]) == 2
    outbound_leg, return_leg = asym["legs"]
    assert outbound_leg["leg_name"] == "outbound"
    assert return_leg["leg_name"] == "return"
    assert outbound_leg["elevation_gain_m"] == 500.0
    assert outbound_leg["elevation_loss_m"] == 150.0
    assert return_leg["elevation_gain_m"] == 150.0
    assert return_leg["elevation_loss_m"] == 500.0
    assert outbound_leg["predicted_kwh"] > return_leg["predicted_kwh"]
    assert (outbound_leg["predicted_kwh"] + return_leg["predicted_kwh"]) == pytest.approx(
        asym["predicted_kwh"], abs=1e-4
    )
    assert _breakdown_sum(asym["factor_breakdown"]) == pytest.approx(
        asym["predicted_kwh"], abs=1e-4
    )

    # 4b. Round-trip symmetric elevation produces identical outbound/return energy
    sym_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": e_transit.id,
            "distance_km": 50.0,
            "speed_kmh": 60.0,
            "elevation_gain_m": 300.0,
            "elevation_loss_m": 300.0,
            "round_trip": True,
        },
    )
    assert sym_resp.status_code == 200, sym_resp.text
    sym = sym_resp.json()
    assert sym["legs"][0]["predicted_kwh"] == sym["legs"][1]["predicted_kwh"]
    assert sym["predicted_kwh"] == pytest.approx(2.0 * sym["legs"][0]["predicted_kwh"], abs=1e-4)

    # 5. Low-battery warning (remaining SoC > 0 and <= threshold)
    low_batt_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": e_transit.id,
            "distance_km": 50.0,
            "speed_kmh": 70.0,
            "starting_soc_percent": 32.0,
            "low_battery_threshold_percent": 20.0,
        },
    )
    assert low_batt_resp.status_code == 200, low_batt_resp.text
    low_batt = low_batt_resp.json()
    assert 0.0 < low_batt["remaining_soc_percent"] <= 20.0
    assert low_batt["low_battery_warning"] is True
    assert low_batt["insufficient_battery"] is False
    assert any("Low battery warning" in w for w in low_batt["warnings"])

    # 6. Insufficient battery (trip exceeds starting SoC)
    insuff_resp = client.post(
        "/api/v1/predict/range",
        json={
            "vehicle_id": e_transit.id,
            "distance_km": 300.0,
            "speed_kmh": 90.0,
            "starting_soc_percent": 25.0,
        },
    )
    assert insuff_resp.status_code == 200, insuff_resp.text
    insuff = insuff_resp.json()
    assert insuff["insufficient_battery"] is True
    assert insuff["low_battery_warning"] is True
    assert insuff["battery_consumed_percent"] > 25.0
    assert insuff["remaining_soc_percent"] == 0.0
    assert insuff["remaining_range_km"] == 0.0
    assert any("Insufficient battery" in w for w in insuff["warnings"])


def test_predict_endpoints_error_handling_404_and_422(predict_api_env) -> None:
    client, TestingSessionLocal = predict_api_env
    nexon = _find_vehicle(TestingSessionLocal, make="Tata Motors", model="Nexon.ev")

    assert (
        client.post(
            "/api/v1/predict/physics",
            json={"vehicle_id": 999999, "distance_km": 50.0, "speed_kmh": 60.0},
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/v1/predict/range",
            json={"vehicle_id": 999999, "distance_km": 50.0, "speed_kmh": 60.0},
        ).status_code
        == 404
    )

    assert (
        client.post(
            "/api/v1/predict/physics",
            json={"vehicle_id": nexon.id, "distance_km": -10.0, "speed_kmh": 60.0},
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
                "starting_soc_percent": 115.0,
            },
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
                "starting_soc_percent": 0.0,
            },
        ).status_code
        == 422
    )
