"""Satış faturası satırı."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, ForeignKey, Integer, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesInvoiceLine(TenantBase):
    __tablename__ = "sales_invoice_lines"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    header_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_invoice_headers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    line_no: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    sales_order_line_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_lines.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    source_invoice_line_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_invoice_lines.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    material_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    material_number_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    material_name_snapshot: Mapped[str | None] = mapped_column(String(200), nullable=True)
    material_type_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    unit_of_measure_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id", ondelete="RESTRICT"),
        nullable=True,
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    line_discount_percent: Mapped[Decimal | None] = mapped_column(Numeric(9, 4), nullable=True)
    line_discount_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    vat_rate: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0"), server_default="0",
    )
    otv_rate: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0"), server_default="0",
    )
    # GİB ÖTV vergi türü kodu (malzemeden snapshot); ÖTV oranı > 0 ise e-Fatura için gerekli.
    otv_tax_type_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    # KDV tevkifat kodu (KDVGUT Tablo III; malzemeden snapshot); doluysa e-Faturada tevkifat uygulanır.
    withholding_tax_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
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

    header: Mapped["SalesInvoiceHeader"] = relationship("SalesInvoiceHeader", back_populates="lines")
    source_invoice_line: Mapped["SalesInvoiceLine | None"] = relationship(
        "SalesInvoiceLine",
        remote_side=[id],
        foreign_keys=[source_invoice_line_id],
    )
