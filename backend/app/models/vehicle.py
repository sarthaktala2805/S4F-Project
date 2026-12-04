"""Electric vehicle and per-specification provenance ORM models."""

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy import JSON, Boolean, DateTime, Enum, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

VEHICLE_CATEGORIES: tuple[str, ...] = (
    "car",
    "two_wheeler",
    "three_wheeler",
    "bus",
    "truck",
    "van",
    "pickup",
    "commercial",
)

PROVENANCE_STATUSES: tuple[str, ...] = (
    "verified",
    "estimated",
    "unknown",
    "unavailable",
)

PROVENANCE_SOURCE_TYPES: tuple[str, ...] = (
    "oem_spec",
    "gov_homologation",
    "manufacturer_brochure",
    "open_dataset",
    "physics_derived",
)


class Vehicle(Base):
    """Global electric vehicle catalog entry with nullable unverified specs."""

    __tablename__ = "vehicles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    make: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    model: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    variant: Mapped[str | None] = mapped_column(String(120), nullable=True)
    model_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    market_country: Mapped[str | None] = mapped_column(String(100), index=True, nullable=True)
    category: Mapped[str] = mapped_column(
        Enum(*VEHICLE_CATEGORIES, name="vehicle_category", native_enum=False),
        index=True,
        nullable=False,
    )

    # Technical specifications: strictly nullable so missing values are never fabricated
    battery_capacity_kwh: Mapped[float | None] = mapped_column(Float, nullable=True)
    usable_battery_kwh: Mapped[float | None] = mapped_column(Float, nullable=True)
    claimed_range_km: Mapped[float | None] = mapped_column(Float, nullable=True)
    range_test_cycle: Mapped[str | None] = mapped_column(String(32), nullable=True)
    motor_power_kw: Mapped[float | None] = mapped_column(Float, nullable=True)
    curb_weight_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    drag_coefficient: Mapped[float | None] = mapped_column(Float, nullable=True)
    frontal_area_m2: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_ac_kw: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_dc_kw: Mapped[float | None] = mapped_column(Float, nullable=True)
    supported_connectors: Mapped[list[str] | dict[str, Any] | None] = mapped_column(
        JSON,
        nullable=True,
    )

    # 3D model mapping and explicit category fallback flag
    model_3d_category: Mapped[str] = mapped_column(
        Enum(*VEHICLE_CATEGORIES, name="model_3d_category", native_enum=False),
        nullable=False,
    )
    model_3d_asset_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_generic_3d_fallback: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=sa.true(),
    )

    # Authentic vehicle photograph metadata (nullable; never substituted with unrelated EV)
    image_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    image_source_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    image_attribution: Mapped[str | None] = mapped_column(String(512), nullable=True)
    image_license: Mapped[str | None] = mapped_column(String(128), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )

    provenance_records: Mapped[list["VehicleSpecProvenance"]] = relationship(
        "VehicleSpecProvenance",
        back_populates="vehicle",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class VehicleSpecProvenance(Base):
    """Per-specification verification metadata and source citation for a Vehicle."""

    __tablename__ = "vehicle_spec_provenance"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    vehicle_id: Mapped[int] = mapped_column(
        ForeignKey("vehicles.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    field_name: Mapped[str] = mapped_column(String(100), nullable=False)
    provenance_status: Mapped[str] = mapped_column(
        Enum(*PROVENANCE_STATUSES, name="provenance_status", native_enum=False),
        nullable=False,
    )
    source_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    source_type: Mapped[str | None] = mapped_column(
        Enum(*PROVENANCE_SOURCE_TYPES, name="provenance_source_type", native_enum=False),
        nullable=True,
    )
    market_country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    model_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    vehicle: Mapped["Vehicle"] = relationship(
        "Vehicle",
        back_populates="provenance_records",
    )
