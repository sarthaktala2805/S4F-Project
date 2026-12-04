"""Integration tests for /api/v1/sdg/* public filtering, RBAC, and ownership checks."""

from __future__ import annotations

import json
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import sessionmaker

from app.core.security import hash_password
from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.user import User
from app.seeds import seed_sdg_hub

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture()
def sdg_api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated, SDG-seeded SQLite DB and FastAPI TestClient."""
    db_file = tmp_path / "test_sdg_api.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_cfg, "head")

    engine = create_engine_for_url(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with TestingSessionLocal() as seed_session:
        seed_sdg_hub(seed_session)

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


def _register_account(
    client: TestClient,
    *,
    email: str,
    full_name: str,
    role: str = "user",
    password: str = "VoltPath#2026",
) -> tuple[dict, dict[str, str]]:
    resp = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": password,
            "full_name": full_name,
            "role": role,
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    return body["user"], headers


def _create_admin_account(
    client: TestClient,
    session_factory,
    *,
    email: str = "sdg-admin@voltpath.dev",
    full_name: str = "SDG Platform Admin",
    password: str = "VoltPathAdmin#2026",
) -> tuple[dict, dict[str, str]]:
    with session_factory() as db:
        admin = User(
            email=email,
            password_hash=hash_password(password),
            full_name=full_name,
            role="admin",
            is_active=True,
        )
        db.add(admin)
        db.commit()

    login_resp = client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )
    assert login_resp.status_code == 200, login_resp.text
    body = login_resp.json()
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    return body["user"], headers


def test_public_sdg_directory_and_collaboration_filters(sdg_api_env) -> None:
    """Public GET endpoints return seeded samples and filter accurately across facets and q."""
    client, _ = sdg_api_env

    partners_resp = client.get("/api/v1/sdg/partners")
    assert partners_resp.status_code == 200, partners_resp.text
    partners_data = partners_resp.json()
    assert "VoltPath AI" not in json.dumps(partners_data)
    assert partners_data["total"] >= 8
    assert all(item["is_seed_sample"] is True for item in partners_data["items"])
    assert "ev_manufacturer" in partners_data["available_facets"]["sectors"]
    assert "India" in partners_data["available_facets"]["countries"]

    # Filter by sector + country + verification_status
    filtered_partners = client.get(
        "/api/v1/sdg/partners",
        params={
            "sector": "university",
            "country": "india",
            "verification_status": "verified",
        },
    )
    assert filtered_partners.status_code == 200, filtered_partners.text
    fp_items = filtered_partners.json()["items"]
    assert len(fp_items) == 1
    assert fp_items[0]["sector"] == "university"
    assert fp_items[0]["country"] == "India"
    assert fp_items[0]["verification_status"] == "verified"

    # Keyword search on partner
    q_partners = client.get("/api/v1/sdg/partners", params={"q": "SuryaGrid"})
    assert q_partners.status_code == 200
    assert q_partners.json()["total"] == 1
    surya_id = q_partners.json()["items"][0]["id"]

    # Escaped LIKE wildcard characters should not match arbitrary rows
    wildcard_partners = client.get("/api/v1/sdg/partners", params={"q": "%_%"})
    assert wildcard_partners.status_code == 200
    assert wildcard_partners.json()["total"] == 0

    # Partner detail endpoint includes linked collaborations
    detail_resp = client.get(f"/api/v1/sdg/partners/{surya_id}")
    assert detail_resp.status_code == 200, detail_resp.text
    detail_data = detail_resp.json()
    assert detail_data["id"] == surya_id
    assert detail_data["collaboration_count"] >= 1
    assert len(detail_data["collaborations"]) == detail_data["collaboration_count"]
    assert detail_data["collaborations"][0]["partner_organization_name"] == detail_data["organization_name"]

    assert client.get("/api/v1/sdg/partners/999999").status_code == 404

    # Collaborations listing + filters
    collabs_resp = client.get("/api/v1/sdg/collaborations")
    assert collabs_resp.status_code == 200, collabs_resp.text
    collabs_data = collabs_resp.json()
    assert "VoltPath AI" not in json.dumps(collabs_data)
    assert collabs_data["total"] >= 6
    assert all(item["is_seed_sample"] is True for item in collabs_data["items"])

    filtered_collabs = client.get(
        "/api/v1/sdg/collaborations",
        params={
            "sector": "university",
            "sdg_focus_area": "open_telemetry_research",
            "collaboration_type": "research_data",
            "status": "open",
        },
    )
    assert filtered_collabs.status_code == 200
    fc_items = filtered_collabs.json()["items"]
    assert len(fc_items) == 1
    assert "2W & 3W" in fc_items[0]["title"]

    # Filter collaborations by keyword matching linked partner organization name
    partner_q_collabs = client.get(
        "/api/v1/sdg/collaborations",
        params={"q": "Bharati Highway FastCharge"},
    )
    assert partner_q_collabs.status_code == 200
    assert partner_q_collabs.json()["total"] == 1

    # Invalid enum filters return 422
    assert (
        client.get("/api/v1/sdg/partners", params={"sector": "invalid_sector"}).status_code
        == 422
    )
    assert (
        client.get("/api/v1/sdg/collaborations", params={"status": "archived"}).status_code
        == 422
    )

    # include_samples=false excludes seeded sample templates
    assert (
        client.get("/api/v1/sdg/partners", params={"include_samples": "false"}).json()["total"]
        == 0
    )
    assert (
        client.get("/api/v1/sdg/collaborations", params={"include_samples": "false"}).json()[
            "total"
        ]
        == 0
    )


def test_sdg_partner_rbac_verification_guard_and_ownership(sdg_api_env) -> None:
    """Enforce partner/admin role for creation, pending forced for non-admin, and owner/admin PATCH/DELETE."""
    client, SessionLocal = sdg_api_env
    user_acc, user_headers = _register_account(
        client,
        email="driver-sdg@voltpath.dev",
        full_name="Driver User",
        role="user",
    )
    partner1, p1_headers = _register_account(
        client,
        email="partner1@voltpath.dev",
        full_name="Partner One",
        role="partner",
    )
    _, p2_headers = _register_account(
        client,
        email="partner2@voltpath.dev",
        full_name="Partner Two",
        role="partner",
    )
    _, admin_headers = _create_admin_account(client, SessionLocal)

    partner_payload = {
        "organization_name": "Kaveri Clean Mobility Lab",
        "sector": "research_institute",
        "sdg_focus_area": "open_telemetry_research",
        "country": "India",
        "city": "Bengaluru",
        "website_url": "https://example.org/kaveri-lab",
        "contact_email": "contact@example.org",
        "description": "Independent EV telemetry validation partner.",
        "verification_status": "verified",
    }

    # Unauthenticated -> 401
    assert client.post("/api/v1/sdg/partners", json=partner_payload).status_code == 401
    assert client.patch("/api/v1/sdg/partners/1", json={"city": "Pune"}).status_code == 401
    assert client.delete("/api/v1/sdg/partners/1").status_code == 401

    # Regular user -> 403
    assert (
        client.post(
            "/api/v1/sdg/partners", headers=user_headers, json=partner_payload
        ).status_code
        == 403
    )

    # Invalid website URL -> 422
    bad_url_payload = {**partner_payload, "website_url": "ftp://invalid.example.org"}
    assert (
        client.post(
            "/api/v1/sdg/partners", headers=p1_headers, json=bad_url_payload
        ).status_code
        == 422
    )

    # Partner1 creates profile -> 201, verification_status forced to pending, is_seed_sample=False
    create_resp = client.post(
        "/api/v1/sdg/partners",
        headers=p1_headers,
        json=partner_payload,
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    p1_partner_id = created["id"]
    assert created["owner_user_id"] == partner1["id"]
    assert created["verification_status"] == "pending"
    assert created["is_seed_sample"] is False

    # Partner2 cannot PATCH or DELETE Partner1's organization -> 403
    assert (
        client.patch(
            f"/api/v1/sdg/partners/{p1_partner_id}",
            headers=p2_headers,
            json={"city": "Hijacked City"},
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"/api/v1/sdg/partners/{p1_partner_id}",
            headers=p2_headers,
        ).status_code
        == 403
    )

    # Partner2 cannot mutate seeded sample partner -> 403
    seeded_id = client.get("/api/v1/sdg/partners").json()["items"][-1]["id"]
    assert (
        client.patch(
            f"/api/v1/sdg/partners/{seeded_id}",
            headers=p2_headers,
            json={"city": "Modified"},
        ).status_code
        == 403
    )

    # Partner1 updates own city while attempting status escalation -> city updates, status stays pending
    p1_patch = client.patch(
        f"/api/v1/sdg/partners/{p1_partner_id}",
        headers=p1_headers,
        json={"city": "Mysuru", "verification_status": "verified"},
    )
    assert p1_patch.status_code == 200, p1_patch.text
    assert p1_patch.json()["city"] == "Mysuru"
    assert p1_patch.json()["verification_status"] == "pending"

    # Admin can verify Partner1's organization and create directly verified partners
    admin_verify = client.patch(
        f"/api/v1/sdg/partners/{p1_partner_id}",
        headers=admin_headers,
        json={"verification_status": "verified"},
    )
    assert admin_verify.status_code == 200
    assert admin_verify.json()["verification_status"] == "verified"

    admin_create = client.post(
        "/api/v1/sdg/partners",
        headers=admin_headers,
        json={
            "organization_name": "Western Grid Utility Collective",
            "sector": "renewable_energy",
            "sdg_focus_area": "clean_energy_grid",
            "country": "India",
            "description": "Admin-onboarded utility consortium.",
            "verification_status": "verified",
        },
    )
    assert admin_create.status_code == 201
    admin_partner_id = admin_create.json()["id"]
    assert admin_create.json()["verification_status"] == "verified"
    assert admin_create.json()["is_seed_sample"] is False

    # include_samples=false shows only the 2 non-sample partners
    live_only = client.get("/api/v1/sdg/partners", params={"include_samples": "false"})
    assert live_only.status_code == 200
    assert live_only.json()["total"] == 2

    # Missing ID -> 404
    assert (
        client.patch(
            "/api/v1/sdg/partners/999999",
            headers=admin_headers,
            json={"city": "Nowhere"},
        ).status_code
        == 404
    )

    # Owner deletes own partner -> 204
    assert (
        client.delete(
            f"/api/v1/sdg/partners/{p1_partner_id}",
            headers=p1_headers,
        ).status_code
        == 204
    )
    assert client.get(f"/api/v1/sdg/partners/{p1_partner_id}").status_code == 404
    # Admin deletes remaining partner -> 204
    assert (
        client.delete(
            f"/api/v1/sdg/partners/{admin_partner_id}",
            headers=admin_headers,
        ).status_code
        == 204
    )
    assert user_acc["role"] == "user"


def test_sdg_collaborations_creation_partner_ownership_and_mutations(sdg_api_env) -> None:
    """Users can post unlinked collabs, partner links require ownership, and PATCH/DELETE check owner/admin."""
    client, SessionLocal = sdg_api_env
    user_acc, user_headers = _register_account(
        client,
        email="researcher@voltpath.dev",
        full_name="Independent Researcher",
        role="user",
    )
    partner1, p1_headers = _register_account(
        client,
        email="org1@voltpath.dev",
        full_name="Org One",
        role="partner",
    )
    _, p2_headers = _register_account(
        client,
        email="org2@voltpath.dev",
        full_name="Org Two",
        role="partner",
    )
    _, admin_headers = _create_admin_account(
        client, SessionLocal, email="collab-admin@voltpath.dev"
    )

    # Partner1 creates a partner org
    p1_partner_resp = client.post(
        "/api/v1/sdg/partners",
        headers=p1_headers,
        json={
            "organization_name": "Sahyadri Charging Network",
            "sector": "charging_provider",
            "sdg_focus_area": "charging_infrastructure",
            "country": "India",
            "city": "Pune",
            "description": "Corridor fast charging operator.",
        },
    )
    assert p1_partner_resp.status_code == 201
    p1_partner_id = p1_partner_resp.json()["id"]

    # Unauthenticated write attempts -> 401
    assert (
        client.post(
            "/api/v1/sdg/collaborations",
            json={
                "title": "Unauth Initiative",
                "summary": "Should be rejected.",
                "sector": "university",
                "sdg_focus_area": "open_telemetry_research",
                "collaboration_type": "research_data",
            },
        ).status_code
        == 401
    )
    assert (
        client.patch(
            "/api/v1/sdg/collaborations/1",
            json={"status": "closed"},
        ).status_code
        == 401
    )
    assert client.delete("/api/v1/sdg/collaborations/1").status_code == 401

    # Regular user submits open collaboration request without partner_id -> 201
    user_collab_resp = client.post(
        "/api/v1/sdg/collaborations",
        headers=user_headers,
        json={
            "title": "Pune-Nashik Grade Telemetry Request",
            "summary": "Seeking elevation & ambient temperature trip logs from EV drivers.",
            "sector": "research_institute",
            "sdg_focus_area": "open_telemetry_research",
            "collaboration_type": "research_data",
            "region_focus": "Maharashtra",
            "contact_email": "researcher@example.org",
            "external_url": "https://example.org/pune-nashik-telemetry",
        },
    )
    assert user_collab_resp.status_code == 201, user_collab_resp.text
    user_collab = user_collab_resp.json()
    user_collab_id = user_collab["id"]
    assert user_collab["created_by_user_id"] == user_acc["id"]
    assert user_collab["partner_id"] is None
    assert user_collab["is_seed_sample"] is False

    # User or Partner2 trying to attach Partner1's partner_id -> 403
    for actor_headers in (user_headers, p2_headers):
        hijack_resp = client.post(
            "/api/v1/sdg/collaborations",
            headers=actor_headers,
            json={
                "partner_id": p1_partner_id,
                "title": "Spoofed Partner Collaboration",
                "summary": "Should not link to another partner.",
                "sector": "charging_provider",
                "sdg_focus_area": "charging_infrastructure",
                "collaboration_type": "charging_corridor",
            },
        )
        assert hijack_resp.status_code == 403

    # Nonexistent partner_id -> 404
    assert (
        client.post(
            "/api/v1/sdg/collaborations",
            headers=p1_headers,
            json={
                "partner_id": 999999,
                "title": "Missing Partner Collaboration",
                "summary": "Unknown partner ID.",
                "sector": "charging_provider",
                "sdg_focus_area": "charging_infrastructure",
                "collaboration_type": "charging_corridor",
            },
        ).status_code
        == 404
    )

    # Partner1 creates collaboration linked to its own partner_id -> 201
    p1_collab_resp = client.post(
        "/api/v1/sdg/collaborations",
        headers=p1_headers,
        json={
            "partner_id": p1_partner_id,
            "title": "Pune-Kolhapur CCS2 Solar Canopy Pilot",
            "summary": "Deploying grid-buffered fast charging bays along NH-48.",
            "sector": "charging_provider",
            "sdg_focus_area": "charging_infrastructure",
            "collaboration_type": "charging_corridor",
            "region_focus": "NH-48 Maharashtra",
            "status": "open",
        },
    )
    assert p1_collab_resp.status_code == 201, p1_collab_resp.text
    p1_collab = p1_collab_resp.json()
    p1_collab_id = p1_collab["id"]
    assert p1_collab["created_by_user_id"] == partner1["id"]
    assert p1_collab["partner_id"] == p1_partner_id
    assert p1_collab["partner_organization_name"] == "Sahyadri Charging Network"

    # Partner2 cannot PATCH or DELETE Partner1's or User's collaboration -> 403
    for target_id in (p1_collab_id, user_collab_id):
        assert (
            client.patch(
                f"/api/v1/sdg/collaborations/{target_id}",
                headers=p2_headers,
                json={"status": "closed"},
            ).status_code
            == 403
        )
        assert (
            client.delete(
                f"/api/v1/sdg/collaborations/{target_id}",
                headers=p2_headers,
            ).status_code
            == 403
        )

    # User updating own collab succeeds, but attempting to link Partner1's partner_id -> 403
    assert (
        client.patch(
            f"/api/v1/sdg/collaborations/{user_collab_id}",
            headers=user_headers,
            json={"partner_id": p1_partner_id},
        ).status_code
        == 403
    )
    user_patch = client.patch(
        f"/api/v1/sdg/collaborations/{user_collab_id}",
        headers=user_headers,
        json={"status": "in_progress"},
    )
    assert user_patch.status_code == 200
    assert user_patch.json()["status"] == "in_progress"

    # Admin can update Partner1's collaboration and delete User's collaboration
    admin_patch = client.patch(
        f"/api/v1/sdg/collaborations/{p1_collab_id}",
        headers=admin_headers,
        json={"status": "in_progress"},
    )
    assert admin_patch.status_code == 200
    assert admin_patch.json()["status"] == "in_progress"

    assert (
        client.delete(
            f"/api/v1/sdg/collaborations/{user_collab_id}",
            headers=admin_headers,
        ).status_code
        == 204
    )

    # Partner1 deletes own collaboration -> 204; missing ID -> 404
    assert (
        client.delete(
            f"/api/v1/sdg/collaborations/{p1_collab_id}",
            headers=p1_headers,
        ).status_code
        == 204
    )
    assert (
        client.delete(
            "/api/v1/sdg/collaborations/999999",
            headers=admin_headers,
        ).status_code
        == 404
    )
