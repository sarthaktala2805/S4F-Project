"""Integration and negative boundary tests for /api/v1/vehicles API endpoints."""

from __future__ import annotations

import json
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import sessionmaker

from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.vehicle import (
    PROVENANCE_SOURCE_TYPES,
    VEHICLE_CATEGORIES,
    Vehicle,
    VehicleSpecProvenance,
)
from app.seeds import TRACKED_SPEC_FIELDS, seed_ev_catalog

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture()
def vehicles_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated, seeded SQLite DB and FastAPI TestClient."""
    db_file = tmp_path / "test_vehicles_api.db"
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


def test_list_vehicles_and_facets_across_all_categories(vehicles_api_env) -> None:
    client, _ = vehicles_api_env

    resp = client.get("/api/v1/vehicles")
    assert resp.status_code == 200, resp.text
    payload = resp.json()

    assert payload["total"] >= 16
    assert payload["limit"] == 24
    assert payload["offset"] == 0
    assert len(payload["items"]) == min(payload["total"], payload["limit"])

    facets = payload["available_facets"]
    assert set(facets["categories"]) == set(VEHICLE_CATEGORIES)
    assert "India" in facets["market_countries"]
    assert "CCS2" in facets["connectors"]
    assert facets["market_countries"] == sorted(facets["market_countries"])
    assert facets["connectors"] == sorted(facets["connectors"])

    for item in payload["items"]:
        summary = item["provenance_summary"]
        assert summary["total_fields"] == len(TRACKED_SPEC_FIELDS)
        assert (
            summary["verified_count"]
            + summary["estimated_count"]
            + summary["unknown_count"]
            + summary["unavailable_count"]
        ) == summary["total_fields"]
        assert item["is_generic_3d_fallback"] is True

    assert "VoltPath AI" not in resp.text


def test_category_filtering_single_multi_and_invalid(vehicles_api_env) -> None:
    client, _ = vehicles_api_env

    individual_totals: dict[str, int] = {}
    for category in VEHICLE_CATEGORIES:
        resp = client.get(f"/api/v1/vehicles?category={category}")
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["total"] >= 2, f"Expected >=2 EVs in category={category}"
        assert all(item["category"] == category for item in data["items"])
        individual_totals[category] = data["total"]

    multi_csv = client.get("/api/v1/vehicles?category=car,two_wheeler")
    assert multi_csv.status_code == 200, multi_csv.text
    multi_csv_data = multi_csv.json()
    assert multi_csv_data["total"] == individual_totals["car"] + individual_totals["two_wheeler"]
    assert {item["category"] for item in multi_csv_data["items"]} == {"car", "two_wheeler"}

    multi_repeated = client.get("/api/v1/vehicles?category=car&category=two_wheeler")
    assert multi_repeated.status_code == 200
    assert multi_repeated.json()["total"] == multi_csv_data["total"]

    invalid_resp = client.get("/api/v1/vehicles?category=spaceship")
    assert invalid_resp.status_code == 422


def test_keyword_search_multifacet_filters_and_null_range_exclusion(vehicles_api_env) -> None:
    client, TestingSessionLocal = vehicles_api_env

    # Insert an extra vehicle with NULL claimed_range_km and NULL supported_connectors
    with TestingSessionLocal() as db:
        null_vehicle = Vehicle(
            make="NullRangeTest",
            model="Prototype EV",
            variant=None,
            model_year=2026,
            market_country="India",
            category="commercial",
            battery_capacity_kwh=None,
            usable_battery_kwh=None,
            claimed_range_km=None,
            range_test_cycle=None,
            motor_power_kw=None,
            curb_weight_kg=None,
            drag_coefficient=None,
            frontal_area_m2=None,
            max_ac_kw=None,
            max_dc_kw=None,
            supported_connectors=None,
            model_3d_category="commercial",
            model_3d_asset_url=None,
            is_generic_3d_fallback=True,
        )
        db.add(null_vehicle)
        db.flush()
        for field_name in TRACKED_SPEC_FIELDS:
            db.add(
                VehicleSpecProvenance(
                    vehicle_id=null_vehicle.id,
                    field_name=field_name,
                    provenance_status="unknown",
                    source_url=None,
                    source_type=None,
                    market_country="India",
                    model_year=2026,
                    last_verified_at=None,
                    notes="Synthetic null-range boundary fixture",
                )
            )
        db.commit()

    # Keyword search
    q_resp = client.get("/api/v1/vehicles?q=Ather")
    assert q_resp.status_code == 200
    q_data = q_resp.json()
    assert q_data["total"] >= 1
    assert any("ather" in item["make"].lower() for item in q_data["items"])

    # Market country filter (case-insensitive)
    country_resp = client.get("/api/v1/vehicles?market_country=india")
    assert country_resp.status_code == 200
    country_data = country_resp.json()
    assert country_data["total"] >= 1
    assert all(
        item["market_country"] is not None and "india" in item["market_country"].lower()
        for item in country_data["items"]
    )

    # Portable connector filter (case-insensitive)
    conn_resp = client.get("/api/v1/vehicles?connector=ccs2")
    assert conn_resp.status_code == 200
    conn_data = conn_resp.json()
    assert conn_data["total"] >= 1
    for item in conn_data["items"]:
        assert item["supported_connectors"] is not None
        assert any(c.lower() == "ccs2" for c in item["supported_connectors"])

    # min_range_km excludes NULL claimed_range_km vehicles
    min_range_1 = client.get("/api/v1/vehicles?min_range_km=1")
    assert min_range_1.status_code == 200
    min_range_1_makes = {item["make"] for item in min_range_1.json()["items"]}
    assert "NullRangeTest" not in min_range_1_makes

    # Confirm the NULL-range vehicle is still findable via q search and preserves null specs
    null_lookup = client.get("/api/v1/vehicles?q=NullRangeTest")
    assert null_lookup.status_code == 200
    assert null_lookup.json()["total"] == 1
    null_item = null_lookup.json()["items"][0]
    assert null_item["claimed_range_km"] is None
    assert null_item["supported_connectors"] is None

    min_range_300 = client.get("/api/v1/vehicles?min_range_km=300")
    assert min_range_300.status_code == 200
    min_300_data = min_range_300.json()
    assert min_300_data["total"] >= 1
    assert all(
        item["claimed_range_km"] is not None and item["claimed_range_km"] >= 300
        for item in min_300_data["items"]
    )

    # Combined multi-facet query
    combined = client.get(
        "/api/v1/vehicles?category=car&market_country=India&connector=CCS2"
    )
    assert combined.status_code == 200
    combined_data = combined.json()
    assert combined_data["total"] >= 1
    for item in combined_data["items"]:
        assert item["category"] == "car"
        assert item["market_country"] == "India"
        assert item["supported_connectors"] is not None
        assert "CCS2" in item["supported_connectors"]


def test_sorting_nulls_last_and_pagination(vehicles_api_env) -> None:
    client, TestingSessionLocal = vehicles_api_env

    # Add a vehicle with NULL claimed_range_km and NULL battery_capacity_kwh to verify nulls_last
    with TestingSessionLocal() as db:
        db.add(
            Vehicle(
                make="ZebraNullSort",
                model="NoRange",
                variant=None,
                model_year=None,
                market_country="India",
                category="two_wheeler",
                battery_capacity_kwh=None,
                usable_battery_kwh=None,
                claimed_range_km=None,
                range_test_cycle=None,
                motor_power_kw=None,
                curb_weight_kg=None,
                drag_coefficient=None,
                frontal_area_m2=None,
                max_ac_kw=None,
                max_dc_kw=None,
                supported_connectors=None,
                model_3d_category="two_wheeler",
                model_3d_asset_url=None,
                is_generic_3d_fallback=True,
            )
        )
        db.commit()

    page1 = client.get("/api/v1/vehicles?limit=5&offset=0").json()
    page2 = client.get("/api/v1/vehicles?limit=5&offset=5").json()
    assert page1["total"] == page2["total"]
    assert len(page1["items"]) == 5
    assert len(page2["items"]) == 5
    ids_page1 = {item["id"] for item in page1["items"]}
    ids_page2 = {item["id"] for item in page2["items"]}
    assert ids_page1.isdisjoint(ids_page2)

    empty_page = client.get("/api/v1/vehicles?limit=5&offset=500").json()
    assert empty_page["items"] == []
    assert empty_page["total"] == page1["total"]

    for sort_key, field_name in (
        ("range_desc", "claimed_range_km"),
        ("battery_desc", "battery_capacity_kwh"),
        ("year_desc", "model_year"),
    ):
        sorted_resp = client.get(f"/api/v1/vehicles?sort_by={sort_key}&limit=50")
        assert sorted_resp.status_code == 200
        values = [item[field_name] for item in sorted_resp.json()["items"]]
        non_null_values = [val for val in values if val is not None]
        first_none_idx = next((idx for idx, val in enumerate(values) if val is None), len(values))
        assert all(val is None for val in values[first_none_idx:]), (
            f"Expected all nulls last for sort_by={sort_key}, got {values}"
        )
        assert non_null_values == sorted(non_null_values, reverse=True)


def test_vehicle_detail_preserves_nulls_and_per_spec_provenance(vehicles_api_env) -> None:
    client, _ = vehicles_api_env

    # Pick a two_wheeler where aerodynamic drag_coefficient is unverified/null
    tw_list = client.get("/api/v1/vehicles?category=two_wheeler").json()["items"]
    target_id = next(
        item["id"] for item in tw_list if item["drag_coefficient"] is None
    )

    detail_resp = client.get(f"/api/v1/vehicles/{target_id}")
    assert detail_resp.status_code == 200, detail_resp.text
    detail = detail_resp.json()

    assert detail["id"] == target_id
    assert detail["drag_coefficient"] is None
    assert detail["is_generic_3d_fallback"] is True
    assert detail["model_3d_category"] == detail["category"]
    assert detail["created_at"]
    assert detail["provenance_summary"]["total_fields"] == len(TRACKED_SPEC_FIELDS)

    records = detail["provenance_records"]
    assert len(records) == len(TRACKED_SPEC_FIELDS)
    assert [r["field_name"] for r in records] == list(TRACKED_SPEC_FIELDS)

    for rec in records:
        field_val = detail[rec["field_name"]]
        if field_val is None:
            assert rec["provenance_status"] in {"unknown", "unavailable"}
        else:
            assert rec["provenance_status"] in {"verified", "estimated"}
            assert rec["source_url"].startswith(("http://", "https://"))
            assert rec["source_type"] in PROVENANCE_SOURCE_TYPES
            assert rec["market_country"]
            assert rec["model_year"] is not None
            assert rec["last_verified_at"] is not None

    assert "VoltPath AI" not in detail_resp.text

    not_found = client.get("/api/v1/vehicles/999999")
    assert not_found.status_code == 404


def test_compare_vehicles_ordering_and_negative_boundaries(vehicles_api_env) -> None:
    client, _ = vehicles_api_env

    items = client.get("/api/v1/vehicles?limit=5").json()["items"]
    id_a, id_b, id_c = items[0]["id"], items[1]["id"], items[2]["id"]

    # Reverse requested order with comma-separated IDs
    csv_resp = client.get(f"/api/v1/vehicles/compare?ids={id_c},{id_a}")
    assert csv_resp.status_code == 200, csv_resp.text
    csv_data = csv_resp.json()
    assert [v["id"] for v in csv_data["vehicles"]] == [id_c, id_a]
    assert all(len(v["provenance_records"]) == len(TRACKED_SPEC_FIELDS) for v in csv_data["vehicles"])

    comparison_field_names = [f["field_name"] for f in csv_data["comparison_fields"]]
    for required_field in ("make", "model", "category", *TRACKED_SPEC_FIELDS):
        assert required_field in comparison_field_names

    assert "VoltPath AI" not in csv_resp.text

    # Repeated query params with 3 IDs
    rep_resp = client.get(f"/api/v1/vehicles/compare?ids={id_b}&ids={id_a}&ids={id_c}")
    assert rep_resp.status_code == 200
    assert [v["id"] for v in rep_resp.json()["vehicles"]] == [id_b, id_a, id_c]

    # Negative boundaries
    assert client.get(f"/api/v1/vehicles/compare?ids={id_a}").status_code == 422
    assert client.get(f"/api/v1/vehicles/compare?ids={id_a},{id_a}").status_code == 422
    assert client.get("/api/v1/vehicles/compare?ids=1,2,3,4,5").status_code == 422
    assert client.get("/api/v1/vehicles/compare?ids=1,abc").status_code == 422

    missing_resp = client.get(f"/api/v1/vehicles/compare?ids={id_a},999999")
    assert missing_resp.status_code == 404
    assert "999999" in missing_resp.text

    # Also verify VoltPath AI never leaks into OpenAPI schema
    openapi_text = json.dumps(app.openapi())
    assert "VoltPath AI" not in openapi_text
