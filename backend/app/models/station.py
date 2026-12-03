"""Charging station ORM model separating static metadata from live availability."""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy import Boolean, DateTime, Enum, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

STATION_PROVENANCE_STATUSES: tuple[str, ...] = (
    "verified",
    "estimated",
    "unknown",
    "unavailable",
)

STATION_AVAILABILITY_STATUSES: tuple[str, ...] = (
    "available",
    "occupied",
    "offline",
    "unknown",
    "unavailable",
)


class ChargingStation(Base):
    """EV charging station with strict static metadata vs. live availability separation."""

    __tablename__ = "charging_stations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Static station metadata
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    operator: Mapped[str | None] = mapped_column(String(150), nullable=True)
    city: Mapped[str | None] = mapped_column(String(120), index=True, nullable=True)
    state: Mapped[str | None] = mapped_column(String(120), index=True, nullable=True)
    country: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        default="India",
        server_default="India",
    )
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    access_type: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Static provenance
    static_provenance_status: Mapped[str] = mapped_column(
        Enum(*STATION_PROVENANCE_STATUSES, name="station_provenance_status", native_enum=False),
        nullable=False,
        default="unknown",
        server_default="unknown",
    )
    source_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    source_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    # Live availability (strictly separated per REQ-14 / ADR-007; never fabricated)
    availability_status: Mapped[str] = mapped_column(
        Enum(*STATION_AVAILABILITY_STATUSES, name="station_availability_status", native_enum=False),
        nullable=False,
        default="unknown",
        server_default="unknown",
    )
    is_live_verified: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa.false(),
    )
    last_live_check_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )

    connectors: Mapped[list["ChargingConnector"]] = relationship(
        "ChargingConnector",
        back_populates="station",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ChargingConnector(Base):
    """Charging connector bay/outlet specification attached to a ChargingStation."""

    __tablename__ = "charging_connectors"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    station_id: Mapped[int] = mapped_column(
        ForeignKey("charging_stations.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    connector_type: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    power_kw: Mapped[float | None] = mapped_column(Float, nullable=True)
    count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    provenance_status: Mapped[str] = mapped_column(
        Enum(*STATION_PROVENANCE_STATUSES, name="connector_provenance_status", native_enum=False),
        nullable=False,
        default="unknown",
        server_default="unknown",
    )

    station: Mapped["ChargingStation"] = relationship(
        "ChargingStation",
        back_populates="connectors",
    )
