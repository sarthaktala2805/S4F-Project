"""SDG 17 Collaboration Hub ORM models for partners and research/mobility initiatives."""

from datetime import datetime
from typing import TYPE_CHECKING

import sqlalchemy as sa
from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.user import User

SDG_SECTORS: tuple[str, ...] = (
    "ev_manufacturer",
    "charging_provider",
    "university",
    "research_institute",
    "renewable_energy",
    "policy_ngo",
    "fleet_operator",
)

SDG_FOCUS_AREAS: tuple[str, ...] = (
    "clean_energy_grid",
    "charging_infrastructure",
    "open_telemetry_research",
    "battery_lifecycle",
    "fleet_electrification",
    "policy_standards",
)

SDG_VERIFICATION_STATUSES: tuple[str, ...] = (
    "pending",
    "verified",
    "rejected",
)

SDG_COLLAB_TYPES: tuple[str, ...] = (
    "research_data",
    "pilot_deployment",
    "charging_corridor",
    "curriculum_training",
    "renewable_integration",
    "policy_working_group",
)

SDG_COLLAB_STATUSES: tuple[str, ...] = (
    "open",
    "in_progress",
    "closed",
)


class SDGPartner(Base):
    """Organization profile participating in the VoltPath SDG 17 Collaboration Hub."""

    __tablename__ = "sdg_partners"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    organization_name: Mapped[str] = mapped_column(String(200), index=True, nullable=False)
    sector: Mapped[str] = mapped_column(
        Enum(*SDG_SECTORS, name="sdg_partner_sector", native_enum=False),
        index=True,
        nullable=False,
    )
    sdg_focus_area: Mapped[str] = mapped_column(
        Enum(*SDG_FOCUS_AREAS, name="sdg_partner_focus_area", native_enum=False),
        index=True,
        nullable=False,
    )
    country: Mapped[str] = mapped_column(
        String(100),
        index=True,
        nullable=False,
        default="India",
        server_default="India",
    )
    city: Mapped[str | None] = mapped_column(String(120), nullable=True)
    website_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    contact_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    verification_status: Mapped[str] = mapped_column(
        Enum(*SDG_VERIFICATION_STATUSES, name="sdg_verification_status", native_enum=False),
        index=True,
        nullable=False,
        default="pending",
        server_default="pending",
    )
    is_seed_sample: Mapped[bool] = mapped_column(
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

    owner_user: Mapped["User | None"] = relationship("User", passive_deletes=True)
    collaborations: Mapped[list["SDGCollaboration"]] = relationship(
        "SDGCollaboration",
        back_populates="partner",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class SDGCollaboration(Base):
    """Open mobility, charging corridor, or research collaboration initiative."""

    __tablename__ = "sdg_collaborations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    partner_id: Mapped[int | None] = mapped_column(
        ForeignKey("sdg_partners.id", ondelete="CASCADE"),
        index=True,
        nullable=True,
    )
    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    sector: Mapped[str] = mapped_column(
        Enum(*SDG_SECTORS, name="sdg_collab_sector", native_enum=False),
        index=True,
        nullable=False,
    )
    sdg_focus_area: Mapped[str] = mapped_column(
        Enum(*SDG_FOCUS_AREAS, name="sdg_collab_focus_area", native_enum=False),
        index=True,
        nullable=False,
    )
    collaboration_type: Mapped[str] = mapped_column(
        Enum(*SDG_COLLAB_TYPES, name="sdg_collab_type", native_enum=False),
        nullable=False,
    )
    region_focus: Mapped[str] = mapped_column(
        String(160),
        nullable=False,
        default="India",
        server_default="India",
    )
    status: Mapped[str] = mapped_column(
        Enum(*SDG_COLLAB_STATUSES, name="sdg_collab_status", native_enum=False),
        index=True,
        nullable=False,
        default="open",
        server_default="open",
    )
    contact_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    external_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_seed_sample: Mapped[bool] = mapped_column(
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

    partner: Mapped["SDGPartner | None"] = relationship(
        "SDGPartner",
        back_populates="collaborations",
    )
    created_by_user: Mapped["User | None"] = relationship("User", passive_deletes=True)
