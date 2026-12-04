"""Community data correction report ORM model."""

from datetime import datetime
from typing import TYPE_CHECKING

import sqlalchemy as sa
from sqlalchemy import DateTime, Enum, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.user import User

REPORT_TARGET_TYPES: tuple[str, ...] = (
    "vehicle",
    "station",
    "route",
)

REPORT_STATUSES: tuple[str, ...] = (
    "open",
    "under_review",
    "resolved",
    "rejected",
)


class Report(Base):
    """Community correction or data-provenance report for vehicles, stations, or routes."""

    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    reporter_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    target_type: Mapped[str] = mapped_column(
        Enum(*REPORT_TARGET_TYPES, name="report_target_type", native_enum=False),
        index=True,
        nullable=False,
    )
    target_id: Mapped[int | None] = mapped_column(Integer, index=True, nullable=True)
    field_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    suggested_value: Mapped[str | None] = mapped_column(String(512), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    source_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    status: Mapped[str] = mapped_column(
        Enum(*REPORT_STATUSES, name="report_status", native_enum=False),
        index=True,
        nullable=False,
        default="open",
        server_default="open",
    )
    admin_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )

    reporter: Mapped["User | None"] = relationship(
        "User",
        foreign_keys=[reporter_user_id],
        passive_deletes=True,
    )
    reviewed_by: Mapped["User | None"] = relationship(
        "User",
        foreign_keys=[reviewed_by_user_id],
        passive_deletes=True,
    )
