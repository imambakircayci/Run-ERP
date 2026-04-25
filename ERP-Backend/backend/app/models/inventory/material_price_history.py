"""Malzeme birim fiyat geçmişi (manuel veya ileride otomatik kaynaklar)."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Numeric, String, Text, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class MaterialPriceHistory(TenantBase):
    __tablename__ = "material_price_history"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    effective_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY", server_default=text("'TRY'"))
    source: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default="MANUAL",
        server_default=text("'MANUAL'"),
        comment="Geniş kategori: MANUAL | PURCHASE_RECEIPT | SALE | IMPORT",
    )
    reference_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    entry_kind: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default="manual_form",
        server_default=text("'manual_form'"),
        comment=(
            "manual_form | material_card_purchase | material_card_sales | "
            "purchase_receipt_line | sales_delivery_line | sales_invoice_line"
        ),
    )
    partner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    quantity: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    moving_average_unit_price: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 4),
        nullable=True,
        comment="Mal kabul sonrası hareketli ortalama alış (snapshot)",
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
