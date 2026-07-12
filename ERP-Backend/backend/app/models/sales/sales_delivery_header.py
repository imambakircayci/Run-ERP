"""Satış teslimat / irsaliye başlığı."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesDeliveryHeader(TenantBase):
    __tablename__ = "sales_delivery_headers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    sales_order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_headers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    delivery_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    document_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    reference_no: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="DRAFT", server_default="DRAFT")
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    ship_to_address_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    transport_method: Mapped[str | None] = mapped_column(String(30), nullable=True)
    driver_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    driver_phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    vehicle_plate: Mapped[str | None] = mapped_column(String(32), nullable=True)
    vehicle_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    package_count: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    gross_weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    volume_m3: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    estimated_arrival_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    warehouse_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    sales_order: Mapped["SalesOrderHeader"] = relationship("SalesOrderHeader", back_populates="deliveries")
    invoice_delivery_links: Mapped[list["SalesInvoiceDeliveryLink"]] = relationship(
        "SalesInvoiceDeliveryLink",
        back_populates="delivery",
    )
    lines: Mapped[list["SalesDeliveryLine"]] = relationship(
        "SalesDeliveryLine",
        back_populates="header",
        cascade="all, delete-orphan",
    )
