"""Mal kabul (GR) belge başlığı — SAS’lı veya SAS’sız."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class PurchaseReceiptHeader(TenantBase):
    __tablename__ = "purchase_receipt_headers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    partner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    receipt_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    document_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    reference_no: Mapped[str | None] = mapped_column(String(128), nullable=True)
    # Tedarikçi fatura / satınalma faturası kaydı oluştuğunda doldurulur (listelerde ayrıştırma).
    supplier_purchase_invoice_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    # Tedarikçi alış faturası kaydı sırasında kullanıcının girdiği belge (fatura) tarihi.
    # `receipt_date` mal kabul tarihiyken bu alan fatura tarihidir; SAF listesinde
    # "Belge tarihi" bu alandan gelir, geriye dönük uyumlulukta `receipt_date`'e düşer.
    supplier_invoice_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Sistem satınalma faturası belge no (SAF-…); tedarikçi resmi no ile karışmaz — register sonrası atanır, silinince boşalır.
    purchase_invoice_document_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    # Tek tedarikçi faturası birden fazla MAK'ı kapsayabilir. Aynı SAF altında birleşen
    # MAK başlıkları aynı grup id'yi taşır; primary id fatura formunun ana kaydıdır.
    supplier_purchase_invoice_group_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
        index=True,
    )
    supplier_purchase_invoice_primary_receipt_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("purchase_receipt_headers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft", server_default="draft")
    currency_code: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY")
    warehouse_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # Belge ayırıcısı: STANDARD = mal kabul (MAK / SAF), RETURN = eski iade MIA+SAFI, RETURN_INV = fatura iadesi (SAFI only).
    # Yeni alan; mevcut tüm kayıtlar varsayılan olarak STANDARD.
    kind: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="STANDARD",
        server_default="STANDARD",
        index=True,
    )
    # Yalnızca RETURN / RETURN_INV belgelerde dolu: kaynak SAF (tedarikçi alış faturası) başlığına işaret eder.
    source_purchase_receipt_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("purchase_receipt_headers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )

    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    lines: Mapped[list["PurchaseReceiptLine"]] = relationship(
        "PurchaseReceiptLine",
        back_populates="header",
        cascade="all, delete-orphan",
    )
