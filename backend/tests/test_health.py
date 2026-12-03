"""Smoke and configuration portability tests for the VoltPath backend."""

import json

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.base import Base
from app.db.session import create_engine_for_url, get_db
from app.main import app


def test_health_endpoint_returns_voltpath_branding() -> None:
    """GET /health returns 200 OK with strictly 'VoltPath' branding."""
    client = TestClient(app)
    response = client.get("/health")

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "VoltPath"
    assert "version" in data
    assert "environment" in data
    assert "VoltPath AI" not in json.dumps(data)
    assert app.title == "VoltPath"
    assert "VoltPath AI" not in app.title


def test_health_v1_alias_returns_ok_and_hidden_from_schema() -> None:
    """GET /api/v1/health returns 200 OK while staying hidden from OpenAPI schema."""
    client = TestClient(app)
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "VoltPath"

    openapi = client.get("/openapi.json").json()
    assert openapi["info"]["title"] == "VoltPath"
    assert "/health" in openapi["paths"]
    assert "/api/v1/health" not in openapi["paths"]


def test_settings_database_url_normalization_and_cors_parsing() -> None:
    """Settings normalize PostgreSQL URLs to psycopg v3 and preserve SQLite URLs."""
    pg_legacy = Settings(DATABASE_URL="postgres://user:pass@localhost:5432/voltpath")
    pg_standard = Settings(DATABASE_URL="postgresql://user:pass@localhost:5432/voltpath")
    pg_psycopg = Settings(DATABASE_URL="postgresql+psycopg://user:pass@localhost:5432/voltpath")
    sqlite_dev = Settings(DATABASE_URL="sqlite:///./voltpath.db")

    assert pg_legacy.normalized_database_url == "postgresql+psycopg://user:pass@localhost:5432/voltpath"
    assert pg_standard.normalized_database_url == "postgresql+psycopg://user:pass@localhost:5432/voltpath"
    assert pg_psycopg.normalized_database_url == "postgresql+psycopg://user:pass@localhost:5432/voltpath"
    assert sqlite_dev.normalized_database_url == "sqlite:///./voltpath.db"

    csv_cors = Settings(CORS_ORIGINS="http://localhost:3000, http://127.0.0.1:3000")
    list_cors = Settings(CORS_ORIGINS=["http://localhost:3000", "http://127.0.0.1:3000"])
    assert csv_cors.cors_origin_list == ["http://localhost:3000", "http://127.0.0.1:3000"]
    assert list_cors.cors_origin_list == ["http://localhost:3000", "http://127.0.0.1:3000"]


def test_sqlite_engine_enforces_foreign_keys() -> None:
    """SQLite engine executes PRAGMA foreign_keys=ON on connection."""
    engine = create_engine_for_url("sqlite:///:memory:")
    try:
        with engine.connect() as conn:
            fk_enabled = conn.execute(text("PRAGMA foreign_keys")).scalar()
        assert fk_enabled == 1
    finally:
        engine.dispose()


def test_get_db_yields_functional_session_and_base_naming_convention() -> None:
    """get_db yields an active SQLAlchemy Session and Base defines Alembic naming conventions."""
    assert "fk" in Base.metadata.naming_convention
    assert "pk" in Base.metadata.naming_convention

    db_gen = get_db()
    session = next(db_gen)
    try:
        assert isinstance(session, Session)
        result = session.execute(text("SELECT 1")).scalar()
        assert result == 1
    finally:
        db_gen.close()
