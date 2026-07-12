"""Satış siparişi başlığı."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesOrderHeader(TenantBase):
    __tablename__ = "sales_order_headers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    partner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    order_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    document_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    reference_no: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="DRAFT", server_default="DRAFT")
    currency_code: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY")
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    exchange_rate_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    quote_reference: Mapped[str | None] = mapped_column(String(100), nullable=True)
    quote_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    delivery_note_policy: Mapped[str] = mapped_column(
        String(20), nullable=False, default="REQUIRED", server_default="REQUIRED",
    )
    order_kind: Mapped[str] = mapped_column(String(20), nullable=False, default="NORMAL", server_default="NORMAL")
    source_invoice_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_invoice_headers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    warehouse_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    header_discount_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default="none", server_default="none",
    )
    header_discount_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)

    show_package_components_on_order_screen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_package_components_on_order_output: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    show_package_components_on_invoice: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    allow_package_component_price_edit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    allow_cumulative_package_price_edit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Önceden bu üç bilgi `notes` içine birleştiriliyordu; artık ayrı saklanır (Genel notlar temiz kalsın).
    ship_to_address_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    order_title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    special_case_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    special_case_note: Mapped[str | None] = mapped_column(Text, nullable=True)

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

    lines: Mapped[list["SalesOrderLine"]] = relationship(
        "SalesOrderLine",
        back_populates="header",
        cascade="all, delete-orphan",
        order_by="SalesOrderLine.line_no",
    )
    reservations: Mapped[list["SalesStockReservation"]] = relationship(
        "SalesStockReservation",
        back_populates="order_header",
        cascade="all, delete-orphan",
    )
    deliveries: Mapped[list["SalesDeliveryHeader"]] = relationship(
        "SalesDeliveryHeader",
        back_populates="sales_order",
        cascade="all, delete-orphan",
    )
    invoices: Mapped[list["SalesInvoiceHeader"]] = relationship(
        "SalesInvoiceHeader",
        back_populates="sales_order",
        foreign_keys="SalesInvoiceHeader.sales_order_id",
        cascade="all, delete-orphan",
    )
