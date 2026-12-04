"""User Dashboard ORM models: garage EVs, saved routes, and logged journeys."""

from datetime import datetime
from typing import TYPE_CHECKING, Any

import sqlalchemy as sa
from sqlalchemy import JSON, Boolean, DateTime, Enum, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.user import User
    from app.models.vehicle import Vehicle

ROUTE_STRATEGIES: tuple[str, ...] = (
    "shortest",
    "fastest",
    "energy_efficient",
    "balanced",
)

CALCULATION_METHODS: tuple[str, ...] = (
    "physics",
    "ml_empirical",
)


class UserVehicle(Base):
    """User's saved garage electric vehicle with optional nickname and live SoC."""

    __tablename__ = "user_vehicles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    vehicle_id: Mapped[int] = mapped_column(
        ForeignKey("vehicles.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    nickname: Mapped[str | None] = mapped_column(String(120), nullable=True)
    current_soc_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_primary: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa.false(),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )

    user: Mapped["User"] = relationship("User", passive_deletes=True)
    vehicle: Mapped["Vehicle"] = relationship("Vehicle", passive_deletes=True)


class SavedRoute(Base):
    """User-saved EV route with GeoJSON geometry, strategy, and predicted energy."""

    __tablename__ = "saved_routes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    vehicle_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicles.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    origin_label: Mapped[str] = mapped_column(String(255), nullable=False)
    destination_label: Mapped[str] = mapped_column(String(255), nullable=False)
    origin_lat: Mapped[float] = mapped_column(Float, nullable=False)
    origin_lon: Mapped[float] = mapped_column(Float, nullable=False)
    destination_lat: Mapped[float] = mapped_column(Float, nullable=False)
    destination_lon: Mapped[float] = mapped_column(Float, nullable=False)
    route_geojson: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    strategy: Mapped[str] = mapped_column(
        Enum(*ROUTE_STRATEGIES, name="saved_route_strategy", native_enum=False),
        nullable=False,
        default="energy_efficient",
        server_default="energy_efficient",
    )
    provider: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="osrm",
        server_default="osrm",
    )
    distance_km: Mapped[float] = mapped_column(Float, nullable=False)
    duration_min: Mapped[float] = mapped_column(Float, nullable=False)
    predicted_kwh: Mapped[float] = mapped_column(Float, nullable=False)
    calculation_method: Mapped[str] = mapped_column(
        Enum(*CALCULATION_METHODS, name="saved_route_calc_method", native_enum=False),
        nullable=False,
        default="physics",
        server_default="physics",
    )
    starting_soc_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    estimated_end_soc_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )

    user: Mapped["User"] = relationship("User", passive_deletes=True)
    vehicle: Mapped["Vehicle | None"] = relationship("Vehicle", passive_deletes=True)


class Journey(Base):
    """User-logged EV journey comparing predicted vs. optional actual kWh consumption."""

    __tablename__ = "journeys"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    vehicle_id: Mapped[int | None] = mapped_column(
        ForeignKey("vehicles.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    saved_route_id: Mapped[int | None] = mapped_column(
        ForeignKey("saved_routes.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    origin_label: Mapped[str] = mapped_column(String(255), nullable=False)
    destination_label: Mapped[str] = mapped_column(String(255), nullable=False)
    route_geojson: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    strategy: Mapped[str | None] = mapped_column(
        Enum(*ROUTE_STRATEGIES, name="journey_strategy", native_enum=False),
        nullable=True,
    )
    distance_km: Mapped[float] = mapped_column(Float, nullable=False)
    duration_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    predicted_kwh: Mapped[float] = mapped_column(Float, nullable=False)
    actual_kwh: Mapped[float | None] = mapped_column(Float, nullable=True)
    calculation_method: Mapped[str] = mapped_column(
        Enum(*CALCULATION_METHODS, name="journey_calc_method", native_enum=False),
        nullable=False,
        default="physics",
        server_default="physics",
    )
    start_soc_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    end_soc_percent: Mapped[float | None] = mapped_column(Float, nullable=True)
    ambient_temp_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    road_condition: Mapped[str | None] = mapped_column(String(64), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    traveled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )

    user: Mapped["User"] = relationship("User", passive_deletes=True)
    vehicle: Mapped["Vehicle | None"] = relationship("Vehicle", passive_deletes=True)
    saved_route: Mapped["SavedRoute | None"] = relationship("SavedRoute", passive_deletes=True)
