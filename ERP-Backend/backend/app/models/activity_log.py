"""Tenant kullanıcı aktivitesi (append-only, public şema).

`admin_audit_log` platform admin'in YÖNETİM işlemlerini tutar; burası ise tenant
kullanıcılarının ERP içindeki her yazma işlemini ve hataya düşen okumalarını tutar.
Destek portalı "kullanıcı ne yaptı, nerede takıldı" sorusunu bu tablodan cevaplar.

Merkezi (tenant şemasında değil) tutulur: destek personeli tek sorguyla çapraz tenant
bakabilsin. Uygulama yalnız INSERT yapar.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 1.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, DateTime, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

#: `actor_type` değerleri
ACTOR_USER = "user"
ACTOR_SUPPORT = "support"  # destek oturumu (impersonation) — Aşama 4
ACTOR_ANONYMOUS = "anonymous"  # kimlik doğrulanamamış istek (401/403)


class ActivityLog(Base):
    __tablename__ = "activity_log"
    __table_args__ = (
        Index("ix_activity_log_tenant_time", "tenant_id", "occurred_at"),
        Index("ix_activity_log_request_id", "request_id"),
        Index("ix_activity_log_actor_time", "actor_user_id", "occurred_at"),
        Index("ix_activity_log_support_session", "support_session_id"),
        # Destek konsolunun ilk ekranı "son hatalar"; kısmi indeks tablonun tamamını
        # taramadan yalnız başarısız istekleri getirir.
        Index(
            "ix_activity_log_failures",
            "occurred_at",
            postgresql_where=text("status_code >= 400"),
        ),
        {"schema": "public"},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True,
    )
    request_id: Mapped[str | None] = mapped_column(String(32), nullable=True)

    tenant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    actor_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    actor_type: Mapped[str] = mapped_column(
        String(16), nullable=False, default=ACTOR_USER, server_default=text("'user'"),
    )

    # Destek oturumundaysa GERÇEK aktör: hangi platform admin'i, hangi oturumda.
    impersonator_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    impersonator_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    support_session_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True,
    )

    method: Mapped[str] = mapped_column(String(10), nullable=False)
    path: Mapped[str] = mapped_column(String(512), nullable=False)
    #: Kullanıcının O ANDA BULUNDUĞU EKRAN (tarayıcıdan `X-Screen-Path` ile gelir).
    #: `path` API ucudur; destek personelinin sorusu ise "hangi ekrandaydı". Süreç/ekran
    #: adı burada saklanmaz, okuma anında menü kataloğundan çözülür (app.core.screen_catalog).
    screen_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    route_template: Mapped[str | None] = mapped_column(String(512), nullable=True)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)

    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(512), nullable=True)

    entity_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    entity_id: Mapped[str | None] = mapped_column(String(128), nullable=True)

    #: İstek gövdesi — MASKELİ ve boyutu sınırlı (bkz. app.core.masking).
    request_body: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)

    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    #: Yapısal hata dökümü — destek personelinin asıl ihtiyacı: hangi alan, hangi kural,
    #: kullanıcı ne göndermiş. Doğrulama hatalarında (422) alan alan doldurulur;
    #: başarısız girişte denenen e-posta gibi bağlamlar da buraya yazılır.
    #: Değerler maskeleme süzgecinden geçer. Bkz. app.core.validation_errors.
    error_detail: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
