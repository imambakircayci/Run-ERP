"""Hata kayıtları (append-only, public şema).

Bugüne kadar bir 500 yalnızca "Sunucu hatası." mesajına dönüşüp kayboluyordu; destek
tarafında bakılacak hiçbir iz yoktu. Bu tablo hem sunucu (`backend`) hem tarayıcı
(`frontend`) hatalarını `request_id` üzerinden `activity_log` ile aynı zaman çizelgesine
bağlar.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 2.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, DateTime, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

SOURCE_BACKEND = "backend"
SOURCE_FRONTEND = "frontend"

LEVEL_ERROR = "error"
LEVEL_WARNING = "warning"


class ErrorLog(Base):
    __tablename__ = "error_log"
    __table_args__ = (
        Index("ix_error_log_tenant_time", "tenant_id", "occurred_at"),
        # Destek konsolu hataları parmak izine göre gruplar ("aynı hata 143 kez").
        Index("ix_error_log_fingerprint_time", "fingerprint", "occurred_at"),
        Index("ix_error_log_request_id", "request_id"),
        {"schema": "public"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True,
    )
    request_id: Mapped[str | None] = mapped_column(String(32), nullable=True)

    tenant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    user_email: Mapped[str | None] = mapped_column(String(255), nullable=True)

    source: Mapped[str] = mapped_column(
        String(16), nullable=False, default=SOURCE_BACKEND, server_default=text("'backend'"),
    )
    level: Mapped[str] = mapped_column(
        String(16), nullable=False, default=LEVEL_ERROR, server_default=text("'error'"),
    )

    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    exc_type: Mapped[str | None] = mapped_column(String(128), nullable=True)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    stack_trace: Mapped[str | None] = mapped_column(Text, nullable=True)

    method: Mapped[str | None] = mapped_column(String(10), nullable=True)
    path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    #: Hatanın alındığı EKRAN (tarayıcıdan `X-Screen-Path`). Arka uç hatası yalnız API
    #: yolunu bilir; destek "hangi ekranda" sorusunu bununla cevaplar.
    screen_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    #: MASKELİ istek gövdesi (bkz. app.core.masking).
    request_body: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(512), nullable=True)

    #: Aynı hatayı gruplamak için: hash(exc_type + rota şablonu + ilk uygulama frame'i).
    fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    sentry_event_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
