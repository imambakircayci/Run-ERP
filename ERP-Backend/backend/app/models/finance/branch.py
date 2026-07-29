"""Şube — SAP şirket kodu / organizasyon şubesi (tenant içi)."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class Branch(TenantBase):
    __tablename__ = "branches"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    is_default: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    # e-Belge gönderen (GİB supplier) kimlik + adres bilgileri — e-Fatura/e-Arşiv UBL'inde kullanılır.
    legal_name: Mapped[str | None] = mapped_column(String(512), nullable=True)  # Resmi ünvan
    tax_office: Mapped[str | None] = mapped_column(String(255), nullable=True)  # Vergi dairesi
    address_line: Mapped[str | None] = mapped_column(Text, nullable=True)       # Açık adres (cadde/sokak/no)
    city: Mapped[str | None] = mapped_column(String(128), nullable=True)        # İl
    district: Mapped[str | None] = mapped_column(String(128), nullable=True)    # İlçe
    postal_code: Mapped[str | None] = mapped_column(String(16), nullable=True)  # Posta kodu
    country: Mapped[str | None] = mapped_column(String(2), nullable=True)       # Ülke ISO kodu (TR)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
