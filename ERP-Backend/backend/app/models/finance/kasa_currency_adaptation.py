"""Kasa — şirket / kasa / para birimi kodu başına muhasebe hesabı (GL id yok; hesap numarası metin)."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class KasaCurrencyAdaptation(TenantBase):
    """Görsel 3: KASA, ŞİRKET, PARA KODU, ACCOUNT, PARA ETİKETİ."""

    __tablename__ = "kasa_currency_adaptations"
    __table_args__ = (
        UniqueConstraint(
            "kasa_code",
            "company_code",
            "currency_label",
            name="uq_kasa_adaptation_kasa_company_ccy",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    kasa_code: Mapped[str] = mapped_column(String(10), nullable=False)
    company_code: Mapped[str] = mapped_column(String(10), nullable=False)
    currency_seq: Mapped[str] = mapped_column(String(4), nullable=False)
    account_number: Mapped[str] = mapped_column(String(20), nullable=False)
    currency_label: Mapped[str] = mapped_column(String(3), nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
