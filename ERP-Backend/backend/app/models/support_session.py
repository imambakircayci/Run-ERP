"""Destek oturumu — bir platform admin'inin bir tenant kullanıcısı adına bağlanması.

Bu tablo erişimin **tek doğruluk kaynağıdır**: token geçerli olsa bile oturum
sonlandırılmış veya süresi dolmuşsa istek reddedilir (bkz. api.deps.get_current_user).
Böylece "oturumu bitir" düğmesi anında etkili olur; Redis'e bağımlılık yoktur.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 4.
"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, Index, Integer, String, Text, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

END_REASON_MANUAL = "manual"
END_REASON_EXPIRED = "expired"
END_REASON_REVOKED = "revoked"


class SupportSession(Base):
    __tablename__ = "support_sessions"
    __table_args__ = (
        Index("ix_support_sessions_tenant_time", "tenant_id", "started_at"),
        Index("ix_support_sessions_admin_time", "admin_id", "started_at"),
        {"schema": "public"},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
    )

    admin_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    admin_email: Mapped[str] = mapped_column(String(255), nullable=False)

    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    target_user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    target_email: Mapped[str] = mapped_column(String(255), nullable=False)

    #: ZORUNLU — neden bağlanıldığı yazılmadan oturum açılamaz.
    reason: Mapped[str] = mapped_column(Text, nullable=False)

    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    end_reason: Mapped[str | None] = mapped_column(String(16), nullable=True)

    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    access_jti: Mapped[str | None] = mapped_column(String(64), nullable=True)

    #: Oturum boyunca yapılan yazma işlemi sayısı — şeffaflık raporunda gösterilir.
    write_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0"),
    )
