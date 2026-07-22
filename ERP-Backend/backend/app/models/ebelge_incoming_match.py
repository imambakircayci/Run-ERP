"""Gelen e-Fatura ↔ satınalma (mal kabul / SAF) eşleştirme kaydı (tenant).

Bir gelen e-fatura işlendiğinde (mevcut belgelerle eşleştirildi ya da e-faturadan
yeni MAK+SAF oluşturuldu) bu tabloya bir kayıt düşer. "Eşleşmemiş gelen faturalar"
= NES gelen listesinde olup burada kaydı OLMAYAN faturalar.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase

# Eşleşme durumları
MATCH_STATUS_MATCHED = "matched"           # mevcut MAK/SAF ile mutabakat yapıldı
MATCH_STATUS_CREATED = "created"           # e-faturadan yeni MAK+SAF oluşturuldu
MATCH_STATUS_IGNORED = "ignored"           # kullanıcı görmezden geldi
MATCH_STATUS_DIRECT_ACCEPTED = "direct_accepted"  # MAK olmadan cariye doğrudan borç


class EBelgeIncomingMatch(TenantBase):
    __tablename__ = "ebelge_incoming_matches"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Gelen e-fatura ETTN (UUID) — tenant içinde tekil; her gelen fatura tek kez işlenir.
    incoming_uuid: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    invoice_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    supplier_vkn: Mapped[str | None] = mapped_column(String(11), nullable=True, index=True)
    supplier_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    issue_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY")
    payable_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)

    status: Mapped[str] = mapped_column(String(16), nullable=False, index=True)

    # Çözülen tedarikçi carisi + bağlanan SAF (mal kabul) başlıkları
    partner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)
    receipt_group_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)
    primary_receipt_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)

    # Satır eşleme + uygulanan aksiyonlar (audit): [{incoming_line_no, receipt_line_id, action, ...}]
    line_map: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
