"""Kullanıcı banka kodu uyarlaması — fiş/banka seçimi (bank_accounts’tan ayrı)."""

from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class UserBankCode(TenantBase):
    __tablename__ = "user_bank_codes"

    company_code: Mapped[str] = mapped_column(String(4), primary_key=True)
    bankcode: Mapped[str] = mapped_column(String(5), primary_key=True)
    bank: Mapped[str] = mapped_column(String(4), primary_key=True)
    branch: Mapped[str] = mapped_column(String(5), primary_key=True)
    bank_acc_num: Mapped[str] = mapped_column(String(34), primary_key=True)

    bankdesc: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    iban: Mapped[str | None] = mapped_column(String(34), nullable=True)
    bankacc: Mapped[str | None] = mapped_column(String(64), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    checkacc: Mapped[str | None] = mapped_column(String(64), nullable=True)
    swift: Mapped[str | None] = mapped_column(String(11), nullable=True)

    address_line1: Mapped[str | None] = mapped_column(String(255), nullable=True)
    address_line2: Mapped[str | None] = mapped_column(String(255), nullable=True)
    city: Mapped[str | None] = mapped_column(String(128), nullable=True)
    district: Mapped[str | None] = mapped_column(String(128), nullable=True)
    postal_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    country_code: Mapped[str | None] = mapped_column(String(2), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
