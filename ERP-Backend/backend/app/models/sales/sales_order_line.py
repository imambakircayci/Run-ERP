"""Satış siparişi satırı — paket kökü / bileşen / normal."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesOrderLine(TenantBase):
    __tablename__ = "sales_order_lines"
    __table_args__ = (UniqueConstraint("header_id", "line_no", name="uq_sales_order_header_line_no"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    header_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_headers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    line_no: Mapped[int] = mapped_column(Integer, nullable=False)
    parent_line_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_lines.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    line_kind: Mapped[str] = mapped_column(String(30), nullable=False, default="NORMAL", server_default="NORMAL")

    material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    material_number_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    material_name_snapshot: Mapped[str | None] = mapped_column(String(200), nullable=True)
    material_type_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)

    unit_of_measure_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id", ondelete="RESTRICT"),
        nullable=False,
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    line_discount_percent: Mapped[Decimal | None] = mapped_column(Numeric(9, 4), nullable=True)
    line_discount_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    vat_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0"))
    otv_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0"), server_default="0")

    bom_header_id_snapshot: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bom_headers.id", ondelete="SET NULL"),
        nullable=True,
    )

    delivered_quantity: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0",
    )
    invoiced_quantity: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0",
    )

    source_invoice_line_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_invoice_lines.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    description_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    header: Mapped["SalesOrderHeader"] = relationship("SalesOrderHeader", back_populates="lines")
    reservations: Mapped[list["SalesStockReservation"]] = relationship(
        "SalesStockReservation",
        back_populates="line",
        cascade="all, delete-orphan",
    )
