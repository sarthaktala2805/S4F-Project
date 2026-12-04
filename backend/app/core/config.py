"""Environment-backed application configuration for VoltPath."""

import json
from functools import lru_cache
from typing import Annotated

from pydantic import model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables and optional .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "VoltPath"
    APP_VERSION: str = "0.1.0"
    ENVIRONMENT: str = "development"
    DATABASE_URL: str = "sqlite:///./voltpath.db"
    SECRET_KEY: str = "voltpath-dev-only-insecure-secret-key-change-me"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    CORS_ORIGINS: Annotated[list[str] | str, NoDecode] = (
        "http://localhost:3000,http://127.0.0.1:3000"
    )

    # External mobility, routing, geocoding, and OpenChargeMap API policies
    OSRM_BASE_URL: str = "https://router.project-osrm.org"
    ORS_BASE_URL: str = "https://api.openrouteservice.org"
    ORS_API_KEY: str | None = None
    NOMINATIM_BASE_URL: str = "https://nominatim.openstreetmap.org"
    OCM_BASE_URL: str = "https://api.openchargemap.io/v3"
    OCM_API_KEY: str | None = None
    HTTP_USER_AGENT: str = "VoltPath/0.1.0 (+https://voltpath.local; contact@voltpath.local)"
    HTTP_TIMEOUT_SECONDS: float = 15.0
    ROUTE_CACHE_TTL_SECONDS: int = 3600
    ROUTE_CACHE_MAX_ENTRIES: int = 256
    GEOCODE_CACHE_TTL_SECONDS: int = 86400
    GEOCODE_MIN_INTERVAL_SECONDS: float = 1.05

    @property
    def cors_origin_list(self) -> list[str]:
        """Return configured CORS origins as a normalized list of strings."""
        if isinstance(self.CORS_ORIGINS, list):
            return [origin.strip() for origin in self.CORS_ORIGINS if origin and origin.strip()]

        raw = self.CORS_ORIGINS.strip()
        if not raw:
            return []

        if raw.startswith("[") and raw.endswith("]"):
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [str(origin).strip() for origin in parsed if str(origin).strip()]
            except json.JSONDecodeError:
                pass

        return [origin.strip() for origin in raw.split(",") if origin.strip()]

    @property
    def normalized_database_url(self) -> str:
        """Convert legacy PostgreSQL URLs to psycopg v3 driver while preserving SQLite URLs."""
        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://"):
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        """Reject insecure defaults and SQLite databases when ENVIRONMENT=production."""
        if self.ENVIRONMENT.strip().lower() == "production":
            if not self.normalized_database_url.startswith("postgresql+psycopg://"):
                raise ValueError(
                    "Production requires a PostgreSQL DATABASE_URL (SQLite is not permitted)."
                )
            secret = self.SECRET_KEY.strip()
            if (
                not secret
                or secret == "voltpath-dev-only-insecure-secret-key-change-me"
                or len(secret.encode("utf-8")) < 32
            ):
                raise ValueError(
                    "Production requires a secure SECRET_KEY of at least 32 bytes."
                )
        return self


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()


settings = get_settings()
