"""Üretim emri başlığı."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class ProductionOrder(TenantBase):
    __tablename__ = "production_orders"
    __table_args__ = (
        UniqueConstraint("order_no", name="uq_production_orders_order_no"),
        UniqueConstraint("barcode_token", name="uq_production_orders_barcode_token"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    order_no: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    barcode_token: Mapped[str] = mapped_column(String(32), nullable=False, index=True)

    source_type: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    source_sales_order_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_headers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    source_sales_order_line_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_lines.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    bom_header_id_snapshot: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bom_headers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    planned_quantity: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    confirmed_quantity: Mapped[Decimal] = mapped_column(
        Numeric(18, 4),
        nullable=False,
        default=Decimal("0"),
        server_default="0",
    )
    scrap_quantity: Mapped[Decimal] = mapped_column(
        Numeric(18, 4),
        nullable=False,
        default=Decimal("0"),
        server_default="0",
    )

    status: Mapped[str] = mapped_column(String(30), nullable=False, default="PLANNED", index=True)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)

    warehouse_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    parent_production_order_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production_orders.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    root_production_order_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production_orders.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    production_level: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    sales_order_document_no_snapshot: Mapped[str | None] = mapped_column(String(64), nullable=True)
    sales_order_line_no_snapshot: Mapped[int | None] = mapped_column(Integer, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    components: Mapped[list["ProductionOrderComponent"]] = relationship(
        "ProductionOrderComponent",
        back_populates="order",
        cascade="all, delete-orphan",
        order_by="ProductionOrderComponent.line_number",
    )
    confirmations: Mapped[list["ProductionConfirmation"]] = relationship(
        "ProductionConfirmation",
        back_populates="order",
        cascade="all, delete-orphan",
        order_by="ProductionConfirmation.created_at",
    )
    units: Mapped[list["ProductionOrderUnit"]] = relationship(
        "ProductionOrderUnit",
        back_populates="order",
        cascade="all, delete-orphan",
        order_by="ProductionOrderUnit.unit_index",
    )
    parent_order: Mapped["ProductionOrder | None"] = relationship(
        "ProductionOrder",
        remote_side="ProductionOrder.id",
        foreign_keys=[parent_production_order_id],
        back_populates="child_orders",
    )
    child_orders: Mapped[list["ProductionOrder"]] = relationship(
        "ProductionOrder",
        foreign_keys=[parent_production_order_id],
        back_populates="parent_order",
    )
