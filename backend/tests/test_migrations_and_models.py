"""Integration tests for Alembic lifecycle, PostgreSQL DDL, and core ORM models."""

import io
from pathlib import Path

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import func, inspect, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateTable

import app.models  # noqa: F401 - ensure all ORM tables are registered
from app.db.base import Base
from app.db.session import create_engine_for_url
from app.models import (
    ChargingConnector,
    ChargingStation,
    Journey,
    MLModel,
    Report,
    SavedRoute,
    SDGCollaboration,
    SDGPartner,
    User,
    UserVehicle,
    Vehicle,
    VehicleSpecProvenance,
)

BACKEND_DIR = Path(__file__).resolve().parents[1]
ALEMBIC_INI_PATH = BACKEND_DIR / "alembic.ini"
EXPECTED_TABLES = {
    "users",
    "vehicles",
    "vehicle_spec_provenance",
    "charging_stations",
    "charging_connectors",
    "ml_models",
    "user_vehicles",
    "saved_routes",
    "journeys",
    "sdg_partners",
    "sdg_collaborations",
    "reports",
}
PHASE5_TABLES = {
    "user_vehicles",
    "saved_routes",
    "journeys",
    "sdg_partners",
    "sdg_collaborations",
    "reports",
}


def _make_alembic_config(output_buffer: io.StringIO | None = None) -> Config:
    """Build an Alembic Config anchored to backend/alembic.ini."""
    if output_buffer is not None:
        return Config(
            str(ALEMBIC_INI_PATH),
            output_buffer=output_buffer,
            stdout=output_buffer,
        )
    return Config(str(ALEMBIC_INI_PATH))


def _sqlite_url(db_path: Path) -> str:
    """Return a cross-platform SQLite SQLAlchemy URL for a Path."""
    return f"sqlite:///{db_path.as_posix()}"


def test_alembic_upgrade_check_downgrade_and_reupgrade(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Alembic 0001 -> 0002 -> 0003 -> 0004 runs upgrade -> check -> downgrade -> upgrade head cleanly."""
    db_url = _sqlite_url(tmp_path / "test_mig.db")
    monkeypatch.setenv("DATABASE_URL", db_url)
    cfg = _make_alembic_config()

    command.upgrade(cfg, "0001")
    engine = create_engine_for_url(db_url)
    try:
        tables_0001 = set(inspect(engine).get_table_names())
        assert {"users", "vehicles", "vehicle_spec_provenance", "charging_stations"}.issubset(tables_0001)
        assert "ml_models" not in tables_0001
        assert "charging_connectors" not in tables_0001
        assert PHASE5_TABLES.isdisjoint(tables_0001)
    finally:
        engine.dispose()

    command.upgrade(cfg, "0002")
    engine = create_engine_for_url(db_url)
    try:
        tables_0002 = set(inspect(engine).get_table_names())
        assert "ml_models" in tables_0002
        assert "charging_connectors" not in tables_0002
        assert PHASE5_TABLES.isdisjoint(tables_0002)
    finally:
        engine.dispose()

    command.upgrade(cfg, "0003")
    engine = create_engine_for_url(db_url)
    try:
        tables_0003 = set(inspect(engine).get_table_names())
        assert "charging_connectors" in tables_0003
        assert PHASE5_TABLES.isdisjoint(tables_0003)
    finally:
        engine.dispose()

    command.upgrade(cfg, "head")

    engine = create_engine_for_url(db_url)
    try:
        inspector = inspect(engine)
        tables = set(inspector.get_table_names())
        assert EXPECTED_TABLES.issubset(tables)

        user_cols = {col["name"] for col in inspector.get_columns("users")}
        assert {"id", "email", "password_hash", "full_name", "role", "is_active", "created_at"} <= user_cols

        vehicle_cols = {col["name"] for col in inspector.get_columns("vehicles")}
        assert {
            "id",
            "make",
            "model",
            "category",
            "battery_capacity_kwh",
            "usable_battery_kwh",
            "drag_coefficient",
            "model_3d_category",
            "is_generic_3d_fallback",
        } <= vehicle_cols

        prov_cols = {col["name"] for col in inspector.get_columns("vehicle_spec_provenance")}
        assert {"id", "vehicle_id", "field_name", "provenance_status", "source_url", "source_type"} <= prov_cols

        station_cols = {col["name"] for col in inspector.get_columns("charging_stations")}
        assert {
            "id",
            "name",
            "latitude",
            "longitude",
            "static_provenance_status",
            "availability_status",
            "is_live_verified",
            "last_live_check_at",
        } <= station_cols

        connector_cols = {col["name"] for col in inspector.get_columns("charging_connectors")}
        assert {
            "id",
            "station_id",
            "connector_type",
            "power_kw",
            "count",
            "provenance_status",
        } <= connector_cols

        ml_model_cols = {col["name"] for col in inspector.get_columns("ml_models")}
        assert {
            "id",
            "version",
            "algorithm",
            "training_dataset_name",
            "training_dataset_license",
            "covered_categories",
            "real_validation_metrics",
            "limitations_disclosure",
            "artifact_path",
            "is_active",
            "trained_at",
            "created_at",
        } <= ml_model_cols

        user_vehicle_cols = {col["name"] for col in inspector.get_columns("user_vehicles")}
        assert {
            "id",
            "user_id",
            "vehicle_id",
            "nickname",
            "current_soc_percent",
            "is_primary",
            "created_at",
        } <= user_vehicle_cols

        saved_route_cols = {col["name"] for col in inspector.get_columns("saved_routes")}
        assert {
            "id",
            "user_id",
            "vehicle_id",
            "name",
            "origin_label",
            "destination_label",
            "origin_lat",
            "origin_lon",
            "destination_lat",
            "destination_lon",
            "route_geojson",
            "strategy",
            "provider",
            "distance_km",
            "duration_min",
            "predicted_kwh",
            "calculation_method",
            "starting_soc_percent",
            "estimated_end_soc_percent",
            "notes",
            "created_at",
        } <= saved_route_cols

        journey_cols = {col["name"] for col in inspector.get_columns("journeys")}
        assert {
            "id",
            "user_id",
            "vehicle_id",
            "saved_route_id",
            "title",
            "origin_label",
            "destination_label",
            "route_geojson",
            "strategy",
            "distance_km",
            "duration_min",
            "predicted_kwh",
            "actual_kwh",
            "calculation_method",
            "start_soc_percent",
            "end_soc_percent",
            "ambient_temp_c",
            "road_condition",
            "notes",
            "traveled_at",
            "created_at",
        } <= journey_cols

        sdg_partner_cols = {col["name"] for col in inspector.get_columns("sdg_partners")}
        assert {
            "id",
            "owner_user_id",
            "organization_name",
            "sector",
            "sdg_focus_area",
            "country",
            "city",
            "website_url",
            "contact_email",
            "description",
            "verification_status",
            "is_seed_sample",
            "created_at",
        } <= sdg_partner_cols

        sdg_collab_cols = {col["name"] for col in inspector.get_columns("sdg_collaborations")}
        assert {
            "id",
            "partner_id",
            "created_by_user_id",
            "title",
            "summary",
            "sector",
            "sdg_focus_area",
            "collaboration_type",
            "region_focus",
            "status",
            "contact_email",
            "external_url",
            "is_seed_sample",
            "created_at",
        } <= sdg_collab_cols

        report_cols = {col["name"] for col in inspector.get_columns("reports")}
        assert {
            "id",
            "reporter_user_id",
            "target_type",
            "target_id",
            "field_name",
            "suggested_value",
            "description",
            "source_url",
            "status",
            "admin_notes",
            "reviewed_by_user_id",
            "reviewed_at",
            "created_at",
        } <= report_cols
    finally:
        engine.dispose()

    # Verify zero schema drift between ORM models and applied migration
    command.check(cfg)

    # Downgrade 0004 -> 0003 and verify Phase 5 tables are removed while 0001..0003 remain
    command.downgrade(cfg, "0003")
    engine = create_engine_for_url(db_url)
    try:
        tables_after_0003_downgrade = set(inspect(engine).get_table_names())
        assert PHASE5_TABLES.isdisjoint(tables_after_0003_downgrade)
        assert {
            "users",
            "vehicles",
            "vehicle_spec_provenance",
            "charging_stations",
            "charging_connectors",
            "ml_models",
        }.issubset(tables_after_0003_downgrade)
    finally:
        engine.dispose()

    # Downgrade 0003 -> 0002 and verify charging_connectors is removed while ml_models/stations remain
    command.downgrade(cfg, "0002")
    engine = create_engine_for_url(db_url)
    try:
        tables_after_0002_downgrade = set(inspect(engine).get_table_names())
        assert "charging_connectors" not in tables_after_0002_downgrade
        assert {
            "users",
            "vehicles",
            "vehicle_spec_provenance",
            "charging_stations",
            "ml_models",
        }.issubset(tables_after_0002_downgrade)
    finally:
        engine.dispose()

    # Downgrade 0002 -> 0001 and verify ml_models is removed while core tables remain
    command.downgrade(cfg, "0001")
    engine = create_engine_for_url(db_url)
    try:
        tables_after_0001_downgrade = set(inspect(engine).get_table_names())
        assert "ml_models" not in tables_after_0001_downgrade
        assert {"users", "vehicles", "vehicle_spec_provenance", "charging_stations"}.issubset(
            tables_after_0001_downgrade
        )
    finally:
        engine.dispose()

    # Downgrade to base and confirm all domain tables are removed
    command.downgrade(cfg, "base")
    engine = create_engine_for_url(db_url)
    try:
        remaining = set(inspect(engine).get_table_names()) - {"alembic_version"}
        assert remaining == set()
    finally:
        engine.dispose()

    # Re-upgrade back to head cleanly
    command.upgrade(cfg, "head")
    engine = create_engine_for_url(db_url)
    try:
        assert EXPECTED_TABLES.issubset(set(inspect(engine).get_table_names()))
    finally:
        engine.dispose()


def test_postgresql_ddl_compilation_and_offline_alembic_sql(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """All 12 ORM models and Alembic 0001..0004 emit valid PostgreSQL DDL with boolean defaults."""
    pg_dialect = postgresql.dialect()
    assert EXPECTED_TABLES.issubset(Base.metadata.tables.keys())
    for table in Base.metadata.tables.values():
        ddl = str(CreateTable(table).compile(dialect=pg_dialect))
        assert f"CREATE TABLE {table.name}" in ddl
        assert "DEFAULT 0" not in ddl
        assert "DEFAULT 1" not in ddl

    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql+psycopg://postgres:postgres@localhost:5432/voltpath",
    )
    sql_buffer = io.StringIO()
    cfg = _make_alembic_config(output_buffer=sql_buffer)

    command.upgrade(cfg, "head", sql=True)
    sql_output = sql_buffer.getvalue()

    for table_name in EXPECTED_TABLES:
        assert f"CREATE TABLE {table_name}" in sql_output

    assert "is_live_verified BOOLEAN DEFAULT false NOT NULL" in sql_output
    assert "is_active BOOLEAN DEFAULT false NOT NULL" in sql_output
    assert "is_active BOOLEAN DEFAULT true NOT NULL" in sql_output
    assert "is_generic_3d_fallback BOOLEAN DEFAULT true NOT NULL" in sql_output
    assert "is_primary BOOLEAN DEFAULT false NOT NULL" in sql_output
    assert "is_seed_sample BOOLEAN DEFAULT false NOT NULL" in sql_output
    assert "DEFAULT 0" not in sql_output
    assert "DEFAULT 1" not in sql_output

    ml_models_ddl = str(CreateTable(Base.metadata.tables["ml_models"]).compile(dialect=pg_dialect))
    assert "is_active BOOLEAN DEFAULT false NOT NULL" in ml_models_ddl

    connectors_ddl = str(
        CreateTable(Base.metadata.tables["charging_connectors"]).compile(dialect=pg_dialect)
    )
    assert "CREATE TABLE charging_connectors" in connectors_ddl
    assert "REFERENCES charging_stations (id) ON DELETE CASCADE" in connectors_ddl

    user_vehicles_ddl = str(
        CreateTable(Base.metadata.tables["user_vehicles"]).compile(dialect=pg_dialect)
    )
    assert "is_primary BOOLEAN DEFAULT false NOT NULL" in user_vehicles_ddl
    assert "REFERENCES users (id) ON DELETE CASCADE" in user_vehicles_ddl
    assert "REFERENCES vehicles (id) ON DELETE CASCADE" in user_vehicles_ddl

    saved_routes_ddl = str(
        CreateTable(Base.metadata.tables["saved_routes"]).compile(dialect=pg_dialect)
    )
    assert "REFERENCES users (id) ON DELETE CASCADE" in saved_routes_ddl
    assert "REFERENCES vehicles (id) ON DELETE SET NULL" in saved_routes_ddl

    journeys_ddl = str(CreateTable(Base.metadata.tables["journeys"]).compile(dialect=pg_dialect))
    assert "REFERENCES users (id) ON DELETE CASCADE" in journeys_ddl
    assert "REFERENCES vehicles (id) ON DELETE SET NULL" in journeys_ddl
    assert "REFERENCES saved_routes (id) ON DELETE SET NULL" in journeys_ddl

    sdg_partners_ddl = str(
        CreateTable(Base.metadata.tables["sdg_partners"]).compile(dialect=pg_dialect)
    )
    assert "is_seed_sample BOOLEAN DEFAULT false NOT NULL" in sdg_partners_ddl
    assert "REFERENCES users (id) ON DELETE SET NULL" in sdg_partners_ddl

    sdg_collabs_ddl = str(
        CreateTable(Base.metadata.tables["sdg_collaborations"]).compile(dialect=pg_dialect)
    )
    assert "is_seed_sample BOOLEAN DEFAULT false NOT NULL" in sdg_collabs_ddl
    assert "REFERENCES sdg_partners (id) ON DELETE CASCADE" in sdg_collabs_ddl
    assert "REFERENCES users (id) ON DELETE SET NULL" in sdg_collabs_ddl

    reports_ddl = str(CreateTable(Base.metadata.tables["reports"]).compile(dialect=pg_dialect))
    assert "REFERENCES users (id) ON DELETE SET NULL" in reports_ddl


def test_vehicle_nullability_and_provenance_cascade_delete(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Missing EV specs remain NULL and deleting a Vehicle cascade-deletes provenance rows."""
    db_url = _sqlite_url(tmp_path / "test_vehicle_cascade.db")
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            vehicle = Vehicle(
                make="Ather",
                model="450X",
                category="two_wheeler",
                model_3d_category="two_wheeler",
                drag_coefficient=None,
                battery_capacity_kwh=None,
            )
            provenance = VehicleSpecProvenance(
                field_name="claimed_range_km",
                provenance_status="verified",
                source_type="oem_spec",
                source_url="https://example.com/ather-450x",
            )
            vehicle.provenance_records.append(provenance)
            session.add(vehicle)
            session.commit()
            session.refresh(vehicle)

            vehicle_id = vehicle.id
            assert vehicle.is_generic_3d_fallback is True
            assert vehicle.drag_coefficient is None
            assert vehicle.battery_capacity_kwh is None
            assert vehicle.usable_battery_kwh is None
            assert vehicle.frontal_area_m2 is None
            assert vehicle.curb_weight_kg is None
            assert vehicle.supported_connectors is None

        # Delete from a fresh session so SQL ON DELETE CASCADE + ORM work cleanly
        with Session(engine) as session:
            stored_vehicle = session.get(Vehicle, vehicle_id)
            assert stored_vehicle is not None
            session.delete(stored_vehicle)
            session.commit()

            remaining_provenance = session.scalar(
                select(func.count()).select_from(VehicleSpecProvenance)
            )
            assert remaining_provenance == 0
    finally:
        engine.dispose()


def test_charging_station_defaults_and_user_unique_email(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ChargingStation defaults live status to unverified/unknown and User enforces unique email."""
    db_url = _sqlite_url(tmp_path / "test_station_user.db")
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            station = ChargingStation(
                name="Bengaluru Indiranagar Fast Hub",
                city="Bengaluru",
                state="Karnataka",
                latitude=12.9784,
                longitude=77.6408,
            )
            session.add(station)
            session.commit()
            session.refresh(station)

            assert station.is_live_verified is False
            assert station.availability_status == "unknown"
            assert station.static_provenance_status == "unknown"
            assert station.country == "India"
            assert station.last_live_check_at is None

            user1 = User(
                email="driver@voltpath.in",
                password_hash="hashed-secret",
                full_name="VoltPath Driver",
            )
            session.add(user1)
            session.commit()
            session.refresh(user1)

            assert user1.role == "user"
            assert user1.is_active is True

            user2 = User(
                email="driver@voltpath.in",
                password_hash="other-hash",
                full_name="Duplicate Driver",
            )
            session.add(user2)
            with pytest.raises(IntegrityError):
                session.commit()
            session.rollback()
    finally:
        engine.dispose()


def test_ml_model_defaults_and_unique_version(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """MLModel defaults is_active to False and enforces a unique version constraint."""
    db_url = _sqlite_url(tmp_path / "test_ml_model.db")
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            model1 = MLModel(
                version="ved-gbr-v1",
                algorithm="GradientBoostingRegressor",
                training_dataset_name="gsoh/VED",
                training_dataset_license="Apache-2.0 (see repository LICENSE and IEEE T-ITS attribution)",
                covered_categories=["car"],
                real_validation_metrics={
                    "mae_wh_per_km": 18.4,
                    "rmse_wh_per_km": 24.9,
                    "r2": 0.74,
                    "sample_count": 1200,
                },
                limitations_disclosure=(
                    "Trained exclusively on passenger cars/PHEVs in Ann Arbor, Michigan (VED); "
                    "Indian 2W/3W, buses, trucks, vans, and pickups fall back to physics_model."
                ),
                artifact_path="ml_artifacts/ved-gbr-v1.joblib",
            )
            session.add(model1)
            session.commit()
            session.refresh(model1)

            assert model1.is_active is False
            assert model1.trained_at is not None
            assert model1.created_at is not None
            assert model1.covered_categories == ["car"]
            assert model1.real_validation_metrics["sample_count"] == 1200

            model_dup = MLModel(
                version="ved-gbr-v1",
                algorithm="RandomForestRegressor",
                training_dataset_name="gsoh/VED",
                training_dataset_license="Apache-2.0",
                covered_categories=["car"],
                real_validation_metrics={"mae_wh_per_km": 20.0},
                limitations_disclosure="Duplicate version constraint test.",
            )
            session.add(model_dup)
            with pytest.raises(IntegrityError):
                session.commit()
            session.rollback()
    finally:
        engine.dispose()


def test_charging_connector_nullability_and_cascade_delete(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ChargingConnector allows null power/count and cascade-deletes when parent station is deleted."""
    db_url = _sqlite_url(tmp_path / "test_station_connector_cascade.db")
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            station = ChargingStation(
                name="Lonavala Expressway Charging Plaza",
                operator="Tata Power EZ Charge",
                city="Lonavala",
                state="Maharashtra",
                latitude=18.7557,
                longitude=73.4091,
                static_provenance_status="estimated",
            )
            station.connectors.extend(
                [
                    ChargingConnector(
                        connector_type="CCS2",
                        power_kw=60.0,
                        count=2,
                        provenance_status="verified",
                    ),
                    ChargingConnector(
                        connector_type="Type 2",
                        power_kw=None,
                        count=None,
                        provenance_status="unknown",
                    ),
                ]
            )
            session.add(station)
            session.commit()
            session.refresh(station)

            station_id = station.id
            assert len(station.connectors) == 2
            type2_conn = next(c for c in station.connectors if c.connector_type == "Type 2")
            assert type2_conn.power_kw is None
            assert type2_conn.count is None
            assert type2_conn.provenance_status == "unknown"

        with Session(engine) as session:
            stored_station = session.get(ChargingStation, station_id)
            assert stored_station is not None
            session.delete(stored_station)
            session.commit()

            remaining_connectors = session.scalar(
                select(func.count()).select_from(ChargingConnector)
            )
            assert remaining_connectors == 0
    finally:
        engine.dispose()


def test_user_dashboard_cascade_delete_and_defaults(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Deleting a User cascades to user_vehicles, saved_routes, and journeys."""
    db_url = _sqlite_url(tmp_path / "test_user_dashboard_cascade.db")
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            user = User(
                email="fleet-owner@voltpath.in",
                password_hash="hashed-password",
                full_name="Fleet Owner",
            )
            vehicle = Vehicle(
                make="Tata",
                model="Nexon.ev",
                variant="Empowered+ LR",
                category="car",
                model_3d_category="car",
                usable_battery_kwh=40.5,
            )
            session.add_all([user, vehicle])
            session.flush()

            user_vehicle = UserVehicle(
                user_id=user.id,
                vehicle_id=vehicle.id,
                nickname="Daily Commuter",
                current_soc_percent=82.0,
            )
            saved_route = SavedRoute(
                user_id=user.id,
                vehicle_id=vehicle.id,
                name="Bengaluru to Mysuru",
                origin_label="Bengaluru",
                destination_label="Mysuru",
                origin_lat=12.9716,
                origin_lon=77.5946,
                destination_lat=12.2958,
                destination_lon=76.6394,
                route_geojson={
                    "type": "LineString",
                    "coordinates": [[77.5946, 12.9716], [76.6394, 12.2958]],
                },
                distance_km=145.2,
                duration_min=170.0,
                predicted_kwh=21.8,
                starting_soc_percent=90.0,
                estimated_end_soc_percent=36.2,
            )
            session.add_all([user_vehicle, saved_route])
            session.flush()

            journey = Journey(
                user_id=user.id,
                vehicle_id=vehicle.id,
                saved_route_id=saved_route.id,
                title="Morning Highway Run",
                origin_label="Bengaluru",
                destination_label="Mysuru",
                distance_km=145.2,
                duration_min=168.0,
                predicted_kwh=21.8,
                actual_kwh=22.4,
                start_soc_percent=90.0,
                end_soc_percent=34.7,
                ambient_temp_c=29.5,
                road_condition="highway",
            )
            session.add(journey)
            session.commit()
            session.refresh(user_vehicle)
            session.refresh(saved_route)
            session.refresh(journey)

            user_id = user.id
            assert user_vehicle.is_primary is False
            assert saved_route.strategy == "energy_efficient"
            assert saved_route.provider == "osrm"
            assert saved_route.calculation_method == "physics"
            assert journey.calculation_method == "physics"
            assert journey.traveled_at is not None
            assert journey.created_at is not None

        with Session(engine) as session:
            stored_user = session.get(User, user_id)
            assert stored_user is not None
            session.delete(stored_user)
            session.commit()

            assert session.scalar(select(func.count()).select_from(UserVehicle)) == 0
            assert session.scalar(select(func.count()).select_from(SavedRoute)) == 0
            assert session.scalar(select(func.count()).select_from(Journey)) == 0
    finally:
        engine.dispose()


def test_sdg_partner_cascade_delete_and_report_target_types(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Deleting an SDGPartner cascades to sdg_collaborations and Report accepts vehicle/station/route."""
    db_url = _sqlite_url(tmp_path / "test_sdg_and_reports.db")
    monkeypatch.setenv("DATABASE_URL", db_url)
    command.upgrade(_make_alembic_config(), "head")

    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            user = User(
                email="researcher@voltpath.in",
                password_hash="hashed-password",
                full_name="SDG Researcher",
                role="partner",
            )
            session.add(user)
            session.flush()

            partner = SDGPartner(
                owner_user_id=user.id,
                organization_name="IIT Madras Clean Mobility Lab",
                sector="university",
                sdg_focus_area="open_telemetry_research",
                city="Chennai",
                description="Open real-world Indian EV telemetry and charging grid study.",
            )
            partner.collaborations.append(
                SDGCollaboration(
                    created_by_user_id=user.id,
                    title="South India 2W Telemetry Benchmark",
                    summary="Seeking fleet and OEM partners for anonymized 2-wheeler energy logs.",
                    sector="university",
                    sdg_focus_area="open_telemetry_research",
                    collaboration_type="research_data",
                )
            )
            session.add(partner)

            reports = [
                Report(
                    reporter_user_id=user.id,
                    target_type="vehicle",
                    target_id=1,
                    field_name="usable_battery_kwh",
                    suggested_value="40.5",
                    description="Updated per OEM spec sheet.",
                    source_url="https://example.com/oem-spec",
                ),
                Report(
                    reporter_user_id=user.id,
                    target_type="station",
                    target_id=10,
                    field_name="power_kw",
                    suggested_value="60",
                    description="Upgraded DC fast charger cabinet.",
                ),
                Report(
                    reporter_user_id=user.id,
                    target_type="route",
                    target_id=None,
                    field_name="elevation_profile",
                    suggested_value="NH44 Ghat gradient note",
                    description="Missing highway diversion near Krishnagiri.",
                ),
            ]
            session.add_all(reports)
            session.commit()
            session.refresh(partner)
            session.refresh(reports[0])

            partner_id = partner.id
            user_id = user.id
            assert partner.country == "India"
            assert partner.verification_status == "pending"
            assert partner.is_seed_sample is False
            assert partner.collaborations[0].region_focus == "India"
            assert partner.collaborations[0].status == "open"
            assert partner.collaborations[0].is_seed_sample is False
            assert reports[0].status == "open"
            assert reports[0].created_at is not None

        with Session(engine) as session:
            stored_partner = session.get(SDGPartner, partner_id)
            assert stored_partner is not None
            session.delete(stored_partner)
            session.commit()

            assert session.scalar(select(func.count()).select_from(SDGCollaboration)) == 0

        with Session(engine) as session:
            stored_user = session.get(User, user_id)
            assert stored_user is not None
            session.delete(stored_user)
            session.commit()

            remaining_reports = session.scalars(select(Report)).all()
            assert len(remaining_reports) == 3
            assert {r.target_type for r in remaining_reports} == {"vehicle", "station", "route"}
            assert all(r.reporter_user_id is None for r in remaining_reports)
    finally:
        engine.dispose()
