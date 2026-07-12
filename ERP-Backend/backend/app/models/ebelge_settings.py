"""Tenant başına tek satır e-Belge / NES entegratör ayarları.

Gizli alanlar (`nes_api_key_enc`, `nes_password_enc`) şifreli saklanır
(bkz. app/core/encryption.py). NES kimlik bilgileri .env'de DEĞİL, burada tutulur;
admin panelinden şirket bazında yönetilir.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class EBelgeSettings(TenantBase):
    __tablename__ = "ebelge_settings"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    # Bu tenant'ın kullanacağı entegratör (public.ebelge_integrators.id).
    # Cross-schema referans olduğu için sabit FK yok; varlığı serviste doğrulanır.
    integrator_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)

    # Entegratör ortamı: 'test' | 'prod' (entegratörden bağımsız override)
    environment: Mapped[str] = mapped_column(
        String(8), nullable=False, default="test", server_default="test",
    )

    # Şirkete özel kimlik (seçili entegratör için; boşsa entegratör varsayılanı kullanılır)
    vkn: Mapped[str | None] = mapped_column(String(11), nullable=True)
    username: Mapped[str | None] = mapped_column(String(255), nullable=True)
    password_enc: Mapped[str | None] = mapped_column(String(512), nullable=True)
    api_key_enc: Mapped[str | None] = mapped_column(String(512), nullable=True)
    sender_alias: Mapped[str | None] = mapped_column(String(255), nullable=True)
    mailbox_alias: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # Belge serisi / numaralandırma ön ekleri
    einvoice_prefix: Mapped[str] = mapped_column(
        String(3), nullable=False, default="AAA", server_default="AAA",
    )
    earchive_prefix: Mapped[str] = mapped_column(
        String(3), nullable=False, default="EAR", server_default="EAR",
    )
    edespatch_prefix: Mapped[str] = mapped_column(
        String(3), nullable=False, default="IRS", server_default="IRS",
    )
    serial_year: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Otomasyon tercihleri
    auto_send: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
    )
    auto_accept_incoming: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
    )
    auto_save_incoming: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
