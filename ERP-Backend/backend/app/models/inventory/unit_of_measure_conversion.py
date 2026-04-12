"""Birim dönüşümü — global veya malzemeye özel (SAP T006D / MARM benzeri)."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Numeric, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class UnitOfMeasureConversion(TenantBase):
    __tablename__ = "unit_of_measure_conversions"
    __table_args__ = (
        UniqueConstraint(
            "material_id",
            "from_unit_id",
            "to_unit_id",
            name="uq_uom_conversion_material_from_to",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    material_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    from_unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=False,
    )
    to_unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=False,
    )
    numerator: Mapped[float] = mapped_column(Numeric(18, 6), nullable=False)
    denominator: Mapped[float] = mapped_column(Numeric(18, 6), nullable=False, default=1)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
