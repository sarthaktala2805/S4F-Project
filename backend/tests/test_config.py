"""Tests for VoltPath environment and production security settings."""

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_development_allows_sqlite_and_dev_secret() -> None:
    s = Settings(ENVIRONMENT="development")
    assert s.normalized_database_url.startswith("sqlite:///")


def test_production_rejects_sqlite_database_url() -> None:
    with pytest.raises(ValidationError, match="PostgreSQL DATABASE_URL"):
        Settings(
            ENVIRONMENT="production",
            DATABASE_URL="sqlite:///./voltpath.db",
            SECRET_KEY="a" * 32,
        )


def test_production_rejects_dev_or_short_secret_key() -> None:
    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(
            ENVIRONMENT="production",
            DATABASE_URL="postgresql://user:pass@ep-demo.neon.tech/voltpath?sslmode=require",
            SECRET_KEY="voltpath-dev-only-insecure-secret-key-change-me",
        )

    with pytest.raises(ValidationError, match="SECRET_KEY"):
        Settings(
            ENVIRONMENT="production",
            DATABASE_URL="postgresql://user:pass@ep-demo.neon.tech/voltpath?sslmode=require",
            SECRET_KEY="too-short",
        )


def test_production_accepts_postgres_and_strong_secret() -> None:
    s = Settings(
        ENVIRONMENT="production",
        DATABASE_URL="postgres://user:pass@ep-demo.neon.tech/voltpath?sslmode=require",
        SECRET_KEY="x" * 32,
    )
    assert s.normalized_database_url.startswith("postgresql+psycopg://")
