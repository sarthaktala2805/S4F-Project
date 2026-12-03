"""Empirical ML model registry ORM model for real-world EV energy prediction."""

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy import JSON, Boolean, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class MLModel(Base):
    """Registered empirical ML model with real-world dataset provenance and metrics."""

    __tablename__ = "ml_models"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    version: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    algorithm: Mapped[str] = mapped_column(String(128), nullable=False)
    training_dataset_name: Mapped[str] = mapped_column(String(255), nullable=False)
    training_dataset_license: Mapped[str] = mapped_column(String(512), nullable=False)
    covered_categories: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    real_validation_metrics: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    limitations_disclosure: Mapped[str] = mapped_column(Text, nullable=False)
    artifact_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa.false(),
    )
    trained_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )
