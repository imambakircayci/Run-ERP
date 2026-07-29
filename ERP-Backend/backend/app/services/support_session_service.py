"""Destek oturumu servisi — açma, sonlandırma, listeleme.

Bir platform admin'i bir tenant kullanıcısı adına bağlanır. Karar gereği yetki TAMDIR
(kullanıcının yapabildiği her işi yapabilir); denge üç mekanizmayla kurulur:

  1. **Zorunlu sebep** — sebep girilmeden oturum açılamaz,
  2. **Step-up** — uç `support.impersonate` iznini step-up ile ister (bkz. rbac),
  3. **Kimlik uçları hariç** — parola/e-posta değişimi destek token'ıyla yapılamaz
     (bkz. support_tokens.SUPPORT_FORBIDDEN_PATHS).

Ayrıca her oturum ve oturum içindeki her yazma denetim izine düşer; tenant kullanıcısı
bağlantıyı ekranında görür.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 4.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth.audit import write_audit
from app.core.auth.principal import Principal
from app.core.auth.support_tokens import create_support_access_token
from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.exceptions import ERPException
from app.models.support_session import (
    END_REASON_MANUAL,
    SupportSession,
)
from app.models.tenant import Tenant
from app.models.user import User

MIN_REASON_LENGTH = 10

_SESSION_FIELDS = (
    "id", "admin_id", "admin_email", "tenant_id", "target_user_id", "target_email",
    "reason", "started_at", "expires_at", "ended_at", "end_reason", "ip", "write_count",
)


def _serialize(session_row: SupportSession) -> dict[str, Any]:
    data: dict[str, Any] = {}
    for name in _SESSION_FIELDS:
        value = getattr(session_row, name)
        if isinstance(value, (uuid.UUID, datetime)):
            data[name] = str(value) if isinstance(value, uuid.UUID) else value.isoformat()
        else:
            data[name] = value
    data["is_active"] = is_session_active(session_row)
    return data


def is_session_active(session_row: SupportSession) -> bool:
    if session_row.ended_at is not None:
        return False
    expires_at = session_row.expires_at
    if expires_at.tzinfo is None:  # naive kolon değeri (test/eski kayıt) → UTC varsay
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return expires_at > datetime.now(timezone.utc)


class SupportSessionService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def start(
        self,
        *,
        tenant_id: str,
        target_user_id: str,
        reason: str,
        actor: Principal,
        ip: str | None,
    ) -> dict[str, Any]:
        """Yeni destek oturumu açar ve `support_access` token'ı döndürür."""
        reason = (reason or "").strip()
        if len(reason) < MIN_REASON_LENGTH:
            raise ERPException(
                status_code=400,
                detail=(
                    "Destek oturumu açmak için en az "
                    f"{MIN_REASON_LENGTH} karakterlik bir sebep yazmalısınız."
                ),
                error_code="SUPPORT_REASON_REQUIRED",
            )

        tenant = await self._get_tenant(tenant_id)
        if not tenant.is_active:
            raise ERPException(status_code=400, detail="Pasif şirkete destek oturumu açılamaz.")

        user = await self._get_tenant_user(tenant, target_user_id)
        if not user.is_active:
            raise ERPException(
                status_code=400, detail="Pasif kullanıcı adına destek oturumu açılamaz.",
            )

        session_id = uuid.uuid4()
        token, jti, expires_at = create_support_access_token(
            session_id=session_id,
            tenant_id=tenant.id,
            target_user_id=user.id,
            target_email=user.email,
            token_version=user.token_version,
            admin_id=actor.id,
            admin_email=actor.email,
        )

        record = SupportSession(
            id=session_id,
            admin_id=uuid.UUID(actor.id),
            admin_email=actor.email or "",
            tenant_id=tenant.id,
            target_user_id=user.id,
            target_email=user.email,
            reason=reason,
            expires_at=expires_at,
            ip=ip,
            access_jti=jti,
        )
        self.session.add(record)

        await write_audit(
            self.session,
            action="support.session.start",
            actor=actor,
            actor_ip=ip,
            target_type="support_session",
            target_id=str(session_id),
            tenant_id=tenant.id,
            detail={
                "target_user_id": str(user.id),
                "target_email": user.email,
                "reason": reason,
                "expires_at": expires_at.isoformat(),
            },
        )
        await self.session.commit()

        return {
            "session_id": str(session_id),
            "access_token": token,
            "expires_at": expires_at.isoformat(),
            "tenant_id": str(tenant.id),
            "tenant_name": tenant.name,
            "target_user_id": str(user.id),
            "target_email": user.email,
            "target_full_name": user.full_name,
        }

    async def end(
        self,
        session_id: str,
        *,
        actor: Principal,
        ip: str | None,
    ) -> dict[str, Any]:
        """Oturumu sonlandırır — token süresi dolmamış olsa bile erişim anında kesilir."""
        record = await self._get_session(session_id)
        if record.ended_at is not None:
            return _serialize(record)

        record.ended_at = datetime.now(timezone.utc)
        record.end_reason = END_REASON_MANUAL

        await write_audit(
            self.session,
            action="support.session.end",
            actor=actor,
            actor_ip=ip,
            target_type="support_session",
            target_id=str(record.id),
            tenant_id=record.tenant_id,
            detail={"write_count": record.write_count, "target_email": record.target_email},
        )
        await self.session.commit()
        return _serialize(record)

    async def list_sessions(
        self,
        *,
        tenant_id: str | None = None,
        admin_id: str | None = None,
        active_only: bool = False,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        conditions = []
        if tenant_id:
            conditions.append(SupportSession.tenant_id == _uuid_or_400(tenant_id, "şirket"))
        if admin_id:
            conditions.append(SupportSession.admin_id == _uuid_or_400(admin_id, "admin"))
        if active_only:
            conditions.append(SupportSession.ended_at.is_(None))
            conditions.append(SupportSession.expires_at > datetime.now(timezone.utc))

        rows = (
            await self.session.execute(
                select(SupportSession)
                .where(*conditions)
                .order_by(SupportSession.started_at.desc())
                .limit(min(max(limit, 1), 200)),
            )
        ).scalars().all()
        return [_serialize(row) for row in rows]

    async def increment_write_count(self, session_id: uuid.UUID) -> None:
        """Destek oturumunda yapılan yazma işlemini sayar (şeffaflık raporu için)."""
        await self.session.execute(
            update(SupportSession)
            .where(SupportSession.id == session_id)
            .values(write_count=SupportSession.write_count + 1),
        )

    # ── Yardımcılar ───────────────────────────────────────────────────────
    async def _get_session(self, session_id: str) -> SupportSession:
        record = await self.session.get(SupportSession, _uuid_or_400(session_id, "oturum"))
        if record is None:
            raise ERPException(status_code=404, detail="Destek oturumu bulunamadı.")
        return record

    async def _get_tenant(self, tenant_id: str) -> Tenant:
        tenant = (
            await self.session.execute(
                select(Tenant).where(Tenant.id == _uuid_or_400(tenant_id, "şirket")),
            )
        ).scalar_one_or_none()
        if tenant is None:
            raise ERPException(status_code=404, detail="Şirket bulunamadı.")
        if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
            raise ERPException(status_code=400, detail="Şirket şeması doğrulanamadı.")
        return tenant

    async def _get_tenant_user(self, tenant: Tenant, user_id: str) -> User:
        """Kullanıcıyı tenant şemasından okur; sorgu sonrası search_path geri alınır."""
        await self.session.execute(text(f'SET search_path TO "{tenant.schema_name}", public'))
        try:
            user = (
                await self.session.execute(
                    select(User).where(User.id == _uuid_or_400(user_id, "kullanıcı")),
                )
            ).scalar_one_or_none()
        finally:
            await self.session.execute(text("SET search_path TO public"))

        if user is None:
            raise ERPException(status_code=404, detail="Kullanıcı bulunamadı.")
        return user


def _uuid_or_400(value: str, label: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError):
        raise ERPException(status_code=400, detail=f"Geçersiz {label} kimliği.")
