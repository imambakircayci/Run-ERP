"""Satış siparişi ihtiyaç planlaması ara tablosu — satır."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, ForeignKey, Numeric, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesRequirementPlanLine(TenantBase):
    __tablename__ = "sales_requirement_plan_lines"
    __table_args__ = (
        UniqueConstraint(
            "header_id",
            "sales_order_line_id",
            "bucket",
            "material_id",
            name="uq_sales_req_plan_hdr_line_bucket_mat",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    header_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_requirement_plan_headers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    bucket: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    sales_order_line_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_lines.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    order_qty_snapshot: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    on_hand_qty: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    requirement_qty: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    min_order_qty: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    suggested_qty: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    purchase_qty: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    supplier_partner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    header: Mapped["SalesRequirementPlanHeader"] = relationship(
        "SalesRequirementPlanHeader",
        back_populates="lines",
    )
