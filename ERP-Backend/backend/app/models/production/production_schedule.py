"""Üretim çizelgesi — bir üretim emrinin iş merkezi + tarih aralığı ataması (ÜR-7)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Numeric, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class ProductionSchedule(TenantBase):
    """Bir üretim emrinin bir iş merkezine sonlu-kapasite ileri çizelgelenmiş ataması."""

    __tablename__ = "production_schedules"
    __table_args__ = (UniqueConstraint("production_order_id", name="uq_production_schedules_order"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    production_order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production_orders.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    work_center_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("work_centers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    scheduled_start: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    scheduled_end: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    planned_load: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False,
    )
