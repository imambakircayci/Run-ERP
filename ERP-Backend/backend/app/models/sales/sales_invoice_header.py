"""Satış faturası başlığı (stok: irsaliye yoksa 601 burada)."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesInvoiceHeader(TenantBase):
    __tablename__ = "sales_invoice_headers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    sales_order_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_headers.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    partner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    currency_code: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY", server_default="TRY")
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True)
    exchange_rate_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    sales_delivery_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_delivery_headers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    document_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="DRAFT", server_default="DRAFT")
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    ship_to_address_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    billing_address_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    warehouse_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    invoice_kind: Mapped[str] = mapped_column(
        String(20), nullable=False, default="STANDARD", server_default="STANDARD", index=True,
    )
    source_invoice_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_invoice_headers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    return_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    e_invoice_uuid: Mapped[str | None] = mapped_column(String(64), nullable=True)
    e_invoice_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    e_invoice_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    e_invoice_response_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    e_invoice_response_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    e_invoice_response_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    e_invoice_type: Mapped[str | None] = mapped_column(String(32), nullable=True)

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

    sales_order: Mapped["SalesOrderHeader | None"] = relationship(
        "SalesOrderHeader",
        back_populates="invoices",
        foreign_keys=[sales_order_id],
    )
    source_invoice: Mapped["SalesInvoiceHeader | None"] = relationship(
        "SalesInvoiceHeader",
        remote_side=[id],
        foreign_keys=[source_invoice_id],
        back_populates="credit_children",
    )
    credit_children: Mapped[list["SalesInvoiceHeader"]] = relationship(
        "SalesInvoiceHeader",
        back_populates="source_invoice",
        foreign_keys=[source_invoice_id],
    )
    invoice_delivery_links: Mapped[list["SalesInvoiceDeliveryLink"]] = relationship(
        "SalesInvoiceDeliveryLink",
        back_populates="invoice",
        cascade="all, delete-orphan",
    )
    invoice_order_links: Mapped[list["SalesInvoiceOrderLink"]] = relationship(
        "SalesInvoiceOrderLink",
        back_populates="invoice",
        cascade="all, delete-orphan",
    )
    lines: Mapped[list["SalesInvoiceLine"]] = relationship(
        "SalesInvoiceLine",
        back_populates="header",
        cascade="all, delete-orphan",
    )
