"""Integration and security boundary tests for VoltPath authentication and RBAC."""

from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
import pytest
from alembic import command
from alembic.config import Config
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.api.deps import require_roles
from app.api.v1.auth import router as auth_router
from app.core.config import settings
from app.core.security import create_access_token, decode_access_token, hash_password
from app.db.session import create_engine_for_url, get_db
from app.main import app
from app.models.user import User

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture()
def auth_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Provide an isolated Alembic-migrated SQLite DB and TestClient for auth tests."""
    db_file = tmp_path / "test_auth.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(alembic_cfg, "head")

    engine = create_engine_for_url(db_url)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestingSessionLocal, _override_get_db
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_register_user_and_get_me_uses_argon2_and_hides_password_hash(auth_env) -> None:
    client, SessionLocal, _ = auth_env

    resp = client.post(
        "/auth/register",
        json={
            "email": "Driver@VoltPath.dev",
            "password": "StrongPassword#123",
            "full_name": "EV Driver",
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["email"] == "driver@voltpath.dev"
    assert body["user"]["role"] == "user"
    assert "password_hash" not in body["user"]

    with SessionLocal() as db:
        db_user = db.scalar(select(User).where(User.email == "driver@voltpath.dev"))
        assert db_user is not None
        assert db_user.password_hash != "StrongPassword#123"
        assert db_user.password_hash.startswith("$argon2")

    me_resp = client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me_resp.status_code == 200
    me_data = me_resp.json()
    assert me_data["email"] == "driver@voltpath.dev"
    assert me_data["role"] == "user"
    assert "password_hash" not in me_data


def test_register_partner_and_login_case_insensitive_email(auth_env) -> None:
    client, _, _ = auth_env

    reg = client.post(
        "/auth/register",
        json={
            "email": "Partner@Example.com",
            "password": "PartnerPass#2026",
            "full_name": "SDG Partner",
            "role": "partner",
        },
    )
    assert reg.status_code == 201
    reg_user_id = reg.json()["user"]["id"]

    login_resp = client.post(
        "/auth/login",
        json={
            "email": "  PARTNER@example.COM ",
            "password": "PartnerPass#2026",
        },
    )
    assert login_resp.status_code == 200
    login_body = login_resp.json()
    claims = decode_access_token(login_body["access_token"])
    assert claims["sub"] == str(reg_user_id)
    assert claims["role"] == "partner"

    me_resp = client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {login_body['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["role"] == "partner"


def test_seeded_admin_login_and_me(auth_env) -> None:
    client, SessionLocal, _ = auth_env

    with SessionLocal() as db:
        admin = User(
            email="admin@voltpath.dev",
            password_hash=hash_password("AdminSecret#2026"),
            full_name="VoltPath Admin",
            role="admin",
            is_active=True,
        )
        db.add(admin)
        db.commit()

    login_resp = client.post(
        "/auth/login",
        json={"email": "admin@voltpath.dev", "password": "AdminSecret#2026"},
    )
    assert login_resp.status_code == 200
    token = login_resp.json()["access_token"]
    assert login_resp.json()["user"]["role"] == "admin"

    me_resp = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["role"] == "admin"


def test_registration_negative_cases_duplicate_admin_escalation_and_validation(auth_env) -> None:
    client, SessionLocal, _ = auth_env

    first = client.post(
        "/auth/register",
        json={
            "email": "dup@voltpath.dev",
            "password": "ValidPassword#1",
            "full_name": "First User",
        },
    )
    assert first.status_code == 201

    dup = client.post(
        "/auth/register",
        json={
            "email": "DUP@voltpath.dev",
            "password": "ValidPassword#2",
            "full_name": "Duplicate User",
        },
    )
    assert dup.status_code == 409

    admin_attempt = client.post(
        "/auth/register",
        json={
            "email": "wannabe-admin@voltpath.dev",
            "password": "ValidPassword#3",
            "full_name": "Wannabe Admin",
            "role": "admin",
        },
    )
    assert admin_attempt.status_code == 403

    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.email == "wannabe-admin@voltpath.dev")) is None

    bad_role = client.post(
        "/auth/register",
        json={
            "email": "badrole@voltpath.dev",
            "password": "ValidPassword#4",
            "full_name": "Bad Role",
            "role": "superuser",
        },
    )
    assert bad_role.status_code == 422

    weak_pw = client.post(
        "/auth/register",
        json={
            "email": "weak@voltpath.dev",
            "password": "short",
            "full_name": "Weak Password",
        },
    )
    assert weak_pw.status_code == 422


def test_login_negative_cases_and_inactive_user(auth_env) -> None:
    client, SessionLocal, _ = auth_env

    client.post(
        "/auth/register",
        json={
            "email": "active@voltpath.dev",
            "password": "CorrectPassword#1",
            "full_name": "Active User",
        },
    )

    wrong_pw = client.post(
        "/auth/login",
        json={"email": "active@voltpath.dev", "password": "WrongPassword#1"},
    )
    assert wrong_pw.status_code == 401

    unknown_email = client.post(
        "/auth/login",
        json={"email": "nobody@voltpath.dev", "password": "CorrectPassword#1"},
    )
    assert unknown_email.status_code == 401

    with SessionLocal() as db:
        inactive = User(
            email="inactive@voltpath.dev",
            password_hash=hash_password("InactivePass#1"),
            full_name="Inactive User",
            role="user",
            is_active=False,
        )
        db.add(inactive)
        db.commit()
        db.refresh(inactive)
        inactive_id = inactive.id

    inactive_login = client.post(
        "/auth/login",
        json={"email": "inactive@voltpath.dev", "password": "InactivePass#1"},
    )
    assert inactive_login.status_code == 403

    inactive_token = create_access_token(inactive_id, "user", "inactive@voltpath.dev")
    inactive_me = client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {inactive_token}"},
    )
    assert inactive_me.status_code == 403


def test_me_rejects_missing_malformed_tampered_and_expired_jwts(auth_env) -> None:
    client, _, _ = auth_env

    assert client.get("/auth/me").status_code == 401
    assert (
        client.get("/auth/me", headers={"Authorization": "Bearer not-a-jwt"}).status_code
        == 401
    )

    wrong_secret_token = jwt.encode(
        {
            "sub": "1",
            "role": "user",
            "email": "x@voltpath.dev",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
        },
        "completely-wrong-secret-key",
        algorithm=settings.ALGORITHM,
    )
    assert (
        client.get(
            "/auth/me", headers={"Authorization": f"Bearer {wrong_secret_token}"}
        ).status_code
        == 401
    )

    expired_token = create_access_token(
        1, "user", "x@voltpath.dev", expires_delta=timedelta(minutes=-5)
    )
    assert (
        client.get(
            "/auth/me", headers={"Authorization": f"Bearer {expired_token}"}
        ).status_code
        == 401
    )


def test_rbac_require_roles_enforcement(auth_env) -> None:
    _, SessionLocal, override_get_db = auth_env

    rbac_app = FastAPI()
    rbac_app.include_router(auth_router, prefix="/auth")
    rbac_app.dependency_overrides[get_db] = override_get_db

    @rbac_app.get("/partner-area")
    def partner_area(current_user: User = Depends(require_roles("partner", "admin"))):
        return {"role": current_user.role}

    @rbac_app.get("/admin-area")
    def admin_area(current_user: User = Depends(require_roles("admin"))):
        return {"role": current_user.role}

    with SessionLocal() as db:
        db.add(
            User(
                email="rbac-admin@voltpath.dev",
                password_hash=hash_password("RbacAdmin#2026"),
                full_name="RBAC Admin",
                role="admin",
                is_active=True,
            )
        )
        db.commit()

    with TestClient(rbac_app) as rbac_client:
        assert rbac_client.get("/partner-area").status_code == 401
        assert rbac_client.get("/admin-area").status_code == 401

        user_tok = rbac_client.post(
            "/auth/register",
            json={
                "email": "rbac-user@voltpath.dev",
                "password": "RbacUser#2026",
                "full_name": "RBAC User",
                "role": "user",
            },
        ).json()["access_token"]
        assert (
            rbac_client.get(
                "/partner-area", headers={"Authorization": f"Bearer {user_tok}"}
            ).status_code
            == 403
        )
        assert (
            rbac_client.get(
                "/admin-area", headers={"Authorization": f"Bearer {user_tok}"}
            ).status_code
            == 403
        )

        partner_tok = rbac_client.post(
            "/auth/register",
            json={
                "email": "rbac-partner@voltpath.dev",
                "password": "RbacPartner#2026",
                "full_name": "RBAC Partner",
                "role": "partner",
            },
        ).json()["access_token"]
        partner_ok = rbac_client.get(
            "/partner-area", headers={"Authorization": f"Bearer {partner_tok}"}
        )
        assert partner_ok.status_code == 200
        assert partner_ok.json() == {"role": "partner"}
        assert (
            rbac_client.get(
                "/admin-area", headers={"Authorization": f"Bearer {partner_tok}"}
            ).status_code
            == 403
        )

        admin_tok = rbac_client.post(
            "/auth/login",
            json={"email": "rbac-admin@voltpath.dev", "password": "RbacAdmin#2026"},
        ).json()["access_token"]
        assert (
            rbac_client.get(
                "/partner-area", headers={"Authorization": f"Bearer {admin_tok}"}
            ).status_code
            == 200
        )
        admin_ok = rbac_client.get(
            "/admin-area", headers={"Authorization": f"Bearer {admin_tok}"}
        )
        assert admin_ok.status_code == 200
        assert admin_ok.json() == {"role": "admin"}
