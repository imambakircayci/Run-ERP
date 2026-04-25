"""Tedarikçi alış faturası — mal kabul ile ön muhasebe bağlantısı (kalem grid öncesi üst kayıt)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Integer, Numeric, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class SupplierPurchaseInvoiceHeader(TenantBase):
    __tablename__ = "supplier_purchase_invoice_headers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    purchase_receipt_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("purchase_receipt_headers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    partner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    invoice_no: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    currency_code: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY")
    payment_terms_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    doc_type: Mapped[str] = mapped_column(String(32), nullable=False, default="efatura", server_default="efatura")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="posted", server_default="posted")

    net_amount: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    vat_amount: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    otv_amount: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False, default=Decimal("0"))
    gross_amount: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)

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
