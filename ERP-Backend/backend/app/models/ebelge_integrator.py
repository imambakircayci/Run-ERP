"""Platform geneli e-Belge entegratör (sağlayıcı) tanımları — PUBLIC şema.

Birden fazla entegratör (NES, Logo, Uyumsoft… ve/veya aynı sağlayıcıdan birden çok
hesap) tanımlanabilir. Her tenant `ebelge_settings.integrator_id` ile bunlardan
birini seçer. Varsayılan kimlik bilgileri (opsiyonel, platform düzeyi) burada;
şirkete özel kimlik tenant şemasındaki `ebelge_settings`'te override edilir.
Gizli alanlar şifreli saklanır (app/core/encryption.py).
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class EBelgeIntegrator(Base):
    __tablename__ = "ebelge_integrators"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Backend adaptörünü belirler: 'nes' (hazır), 'logo', 'uyumsoft' (planlı)
    provider_code: Mapped[str] = mapped_column(String(32), nullable=False)
    environment: Mapped[str] = mapped_column(
        String(8), nullable=False, default="test", server_default="test",
    )
    base_url: Mapped[str | None] = mapped_column(String(512), nullable=True)

    # Opsiyonel platform varsayılan kimliği (şirket override etmezse kullanılır).
    # NES auth = API anahtarı doğrudan Bearer token; ayrı token ucu yok.
    default_vkn: Mapped[str | None] = mapped_column(String(11), nullable=True)
    default_username: Mapped[str | None] = mapped_column(String(255), nullable=True)
    default_password_enc: Mapped[str | None] = mapped_column(String(512), nullable=True)
    default_api_key_enc: Mapped[str | None] = mapped_column(String(512), nullable=True)
    default_sender_alias: Mapped[str | None] = mapped_column(String(255), nullable=True)
    default_mailbox_alias: Mapped[str | None] = mapped_column(String(255), nullable=True)

    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true",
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
