"""POS Terminali / Defteri tanımı.

Her POS terminali bir şubeye ve mutabakat (settlement) banka hesabına bağlıdır.
POS tahsilatları geldiğinde sistem otomatik olarak iki voucher üretebilir:
    1. Banka hesabına net tutar girişi (CASH_RECEIPT)
    2. Komisyon gideri (EXPENSE)

Komisyon iki şekilde tanımlanabilir:
    - commission_type='rate' : commission_rate yüzde (%) cinsinden
    - commission_type='fixed': commission_fixed sabit tutar
"""

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class PosTerminal(TenantBase):
    """Tek bir POS terminali (kart cihazı / sanal POS)."""

    __tablename__ = "pos_terminals"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    # POS terminal kodu (kullanıcı için kısa ID, tenant scope'unda unique olmalı).
    code: Mapped[str] = mapped_column(String(32), nullable=False, index=True)

    # POS terminal adı (ör. "Garanti POS - Kasa 1")
    name: Mapped[str] = mapped_column(String(255), nullable=False)

    # Banka adı (terminal hangi bankaya ait).
    bank_name: Mapped[str | None] = mapped_column(String(128), nullable=True)

    # Terminal seri numarası (cihaz üzerindeki SN).
    terminal_no: Mapped[str | None] = mapped_column(String(32), nullable=True)

    # POS'un bağlı olduğu şube.
    branch_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("branches.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    # Mutabakat (settlement) banka hesabı — POS tahsilatları net olarak buraya yatar.
    settlement_bank_account_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bank_accounts.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )

    # Komisyon tipi: 'rate' (yüzde) veya 'fixed' (sabit tutar).
    commission_type: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
        default="rate",
        server_default="rate",
    )

    # Komisyon yüzdesi — commission_type='rate' iken kullanılır (örn. 1.50 = %1.5).
    commission_rate: Mapped[Decimal] = mapped_column(
        Numeric(6, 3),
        nullable=False,
        default=Decimal("0"),
        server_default="0",
    )

    # Sabit komisyon tutarı — commission_type='fixed' iken kullanılır.
    commission_fixed: Mapped[Decimal] = mapped_column(
        Numeric(18, 2),
        nullable=False,
        default=Decimal("0"),
        server_default="0",
    )

    # Settlement (mutabakat) gün gecikmesi — 0 = aynı gün, 1 = T+1 gün vs.
    settlement_days: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default="1",
    )

    # Para birimi (varsayılan TRY).
    currency_code: Mapped[str] = mapped_column(
        String(3),
        nullable=False,
        default="TRY",
        server_default="TRY",
    )

    # Aktif/Pasif — pasif terminallere yeni fiş girilemez.
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
    )

    note: Mapped[str | None] = mapped_column(String(512), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
