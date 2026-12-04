"""FastAPI application entrypoint for VoltPath."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.admin import router as admin_router
from app.api.v1.auth import router as auth_router
from app.api.v1.dashboard import router as dashboard_router
from app.api.v1.geocode import router as geocode_router
from app.api.v1.predict import router as predict_router
from app.api.v1.reports import router as reports_router
from app.api.v1.routes import router as routes_router
from app.api.v1.sdg import router as sdg_router
from app.api.v1.stations import router as stations_router
from app.api.v1.pois import router as pois_router
from app.api.v1.vehicles import router as vehicles_router
from app.core.config import Settings, get_settings


def create_app(app_settings: Settings | None = None) -> FastAPI:
    """Create and configure the VoltPath FastAPI application instance."""
    resolved_settings = app_settings or get_settings()

    application = FastAPI(
        title=resolved_settings.APP_NAME,
        version=resolved_settings.APP_VERSION,
        description="VoltPath EV mobility intelligence and smart navigation API.",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def _health_payload() -> dict[str, str]:
        return {
            "status": "ok",
            "service": resolved_settings.APP_NAME,
            "version": resolved_settings.APP_VERSION,
            "environment": resolved_settings.ENVIRONMENT,
        }

    @application.get("/health", tags=["health"], summary="Service health check")
    def health_check() -> dict[str, str]:
        """Return service readiness and VoltPath metadata."""
        return _health_payload()

    @application.get("/api/v1/health", include_in_schema=False)
    def health_check_v1() -> dict[str, str]:
        """Versioned alias for service health check."""
        return _health_payload()

    application.include_router(auth_router, prefix="/auth", tags=["auth"])
    application.include_router(
        auth_router,
        prefix="/api/v1/auth",
        tags=["auth-v1"],
        include_in_schema=False,
    )
    application.include_router(
        vehicles_router,
        prefix="/api/v1/vehicles",
        tags=["vehicles"],
    )
    application.include_router(
        predict_router,
        prefix="/api/v1/predict",
        tags=["predict"],
    )
    application.include_router(
        routes_router,
        prefix="/api/v1/routes",
        tags=["routes"],
    )
    application.include_router(
        stations_router,
        prefix="/api/v1/stations",
        tags=["stations"],
    )
    application.include_router(
        geocode_router,
        prefix="/api/v1/geocode",
        tags=["geocode"],
    )
    application.include_router(
        dashboard_router,
        prefix="/api/v1/dashboard",
        tags=["dashboard"],
    )
    application.include_router(
        sdg_router,
        prefix="/api/v1/sdg",
        tags=["sdg"],
    )
    application.include_router(
        reports_router,
        prefix="/api/v1/reports",
        tags=["reports"],
    )
    application.include_router(
        admin_router,
        prefix="/api/v1/admin",
        tags=["admin"],
    )
    application.include_router(
        pois_router,
        prefix="/api/v1/pois",
        tags=["pois"],
    )

    return application


app = create_app()
