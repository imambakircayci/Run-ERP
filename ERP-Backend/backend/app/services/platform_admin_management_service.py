"""Süper admin panelinden admin yönetimi (C1 — admin.manage).

Davet (geçici parola e-posta ile), rol değiştir, aktif/pasif, MFA sıfırla, sil.
Korumalar: son aktif super_admin düşürülemez/pasifleştirilemez/silinemez; kişi kendini
pasifleştiremez/silemez/rolünü düşüremez (kendini kilitleme riski).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import passwords, rbac
from app.core.auth.audit import write_audit
from app.core.auth.principal import Principal
from app.core.constants import normalize_email
from app.core.exceptions import ERPException, ForbiddenError
from app.models.platform_admin import AdminBackupCode, PlatformAdmin
from app.services.email_service import EmailService

_ROLE_LABELS = {
    rbac.ROLE_SUPER_ADMIN: "Süper Yönetici",
    rbac.ROLE_SUPPORT_ADMIN: "Destek Yöneticisi",
    rbac.ROLE_READ_ONLY: "Salt Okuyucu",
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _serialize(a: PlatformAdmin) -> dict[str, Any]:
    return {
        "id": str(a.id),
        "email": a.email,
        "full_name": a.full_name,
        "role": a.role,
        "role_label": _ROLE_LABELS.get(a.role, a.role),
        "is_active": a.is_active,
        "totp_enabled": a.totp_enabled,
        "pending": not a.totp_enabled,  # daveti kabul edip authenticator kurmadı
        "last_login_at": a.last_login_at.isoformat() if a.last_login_at else None,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


class PlatformAdminManagementService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._email = EmailService()

    async def _get(self, admin_id: str) -> PlatformAdmin:
        try:
            pk = uuid.UUID(str(admin_id))
        except (ValueError, TypeError):
            raise ERPException(status_code=400, detail="Geçersiz admin kimliği.")
        admin = await self._session.get(PlatformAdmin, pk)
        if not admin:
            raise ERPException(status_code=404, detail="Admin bulunamadı.")
        return admin

    async def _active_super_count(self) -> int:
        r = await self._session.execute(
            select(func.count()).select_from(PlatformAdmin).where(
                PlatformAdmin.role == rbac.ROLE_SUPER_ADMIN,
                PlatformAdmin.is_active.is_(True),
            ),
        )
        return int(r.scalar_one())

    async def _guard_not_last_super(self, admin: PlatformAdmin, action: str) -> None:
        if admin.role == rbac.ROLE_SUPER_ADMIN and admin.is_active and await self._active_super_count() <= 1:
            raise ERPException(
                status_code=400,
                detail=f"Bu son aktif süper yönetici; {action} için önce başka bir süper yönetici oluşturun.",
            )

    @staticmethod
    def _guard_not_self(admin: PlatformAdmin, actor: Principal, action: str) -> None:
        if str(admin.id) == str(actor.id):
            raise ERPException(status_code=400, detail=f"Kendi hesabınızı {action} bu ekrandan yapamazsınız.")

    # ── işlemler ─────────────────────────────────────────────────────────────
    async def list_admins(self) -> list[dict[str, Any]]:
        rows = (
            await self._session.execute(select(PlatformAdmin).order_by(PlatformAdmin.created_at))
        ).scalars().all()
        return [_serialize(a) for a in rows]

    async def invite(
        self, *, email: str, full_name: str | None, role: str, actor: Principal, ip: str | None,
    ) -> dict[str, Any]:
        if not rbac.is_valid_role(role):
            raise ERPException(status_code=400, detail="Geçersiz rol.")
        norm = normalize_email(email)
        existing = (
            await self._session.execute(
                select(PlatformAdmin).where(func.lower(PlatformAdmin.email) == norm),
            )
        ).scalar_one_or_none()
        if existing:
            raise ERPException(status_code=409, detail="Bu e-posta ile bir admin zaten var.")

        temp_password = passwords.generate_temp_password()
        admin = PlatformAdmin(
            email=norm,
            full_name=full_name,
            hashed_password=passwords.hash_password(temp_password),
            role=role,
            is_active=True,
            totp_enabled=False,
            invited_by=uuid.UUID(actor.id) if _is_uuid(actor.id) else None,
        )
        self._session.add(admin)
        await self._session.flush()

        email_sent = True
        email_error: str | None = None
        try:
            await self._email.send_admin_invite_mail(
                to_email=norm,
                full_name=full_name or norm,
                temp_password=temp_password,
                role_label=_ROLE_LABELS.get(role, role),
            )
        except Exception as exc:  # noqa: BLE001 — SMTP yoksa admin yine oluşsun, parola ekranda dönsün
            email_sent = False
            email_error = str(getattr(exc, "detail", exc))[:200]

        await write_audit(
            self._session, action="admin.create", actor=actor, actor_ip=ip,
            target_type="platform_admin", target_id=str(admin.id),
            detail={"email": norm, "role": role, "email_sent": email_sent},
        )
        await self._session.commit()

        result = _serialize(admin)
        result["email_sent"] = email_sent
        if not email_sent:
            # E-posta gitmediyse süper admin parolayı elle iletebilsin.
            result["temp_password"] = temp_password
            result["email_error"] = email_error
        return result

    async def update_role(self, admin_id: str, role: str, actor: Principal, ip: str | None) -> dict[str, Any]:
        if not rbac.is_valid_role(role):
            raise ERPException(status_code=400, detail="Geçersiz rol.")
        admin = await self._get(admin_id)
        if admin.role != role and role != rbac.ROLE_SUPER_ADMIN:
            # süper adminlikten düşürme → son super guard + self guard
            if admin.role == rbac.ROLE_SUPER_ADMIN:
                self._guard_not_self(admin, actor, "rol değişikliğini")
                await self._guard_not_last_super(admin, "rolü düşürmek")
        old = admin.role
        admin.role = role
        await write_audit(
            self._session, action="admin.role_change", actor=actor, actor_ip=ip,
            target_type="platform_admin", target_id=str(admin.id),
            detail={"from": old, "to": role},
        )
        await self._session.commit()
        return _serialize(admin)

    async def set_active(self, admin_id: str, is_active: bool, actor: Principal, ip: str | None) -> dict[str, Any]:
        admin = await self._get(admin_id)
        if not is_active:
            self._guard_not_self(admin, actor, "pasifleştirmeyi")
            await self._guard_not_last_super(admin, "pasifleştirmek")
        admin.is_active = is_active
        await write_audit(
            self._session, action="admin.set_active", actor=actor, actor_ip=ip,
            target_type="platform_admin", target_id=str(admin.id),
            detail={"is_active": is_active},
        )
        await self._session.commit()
        return _serialize(admin)

    async def reset_mfa(self, admin_id: str, actor: Principal, ip: str | None) -> dict[str, Any]:
        admin = await self._get(admin_id)
        admin.totp_enabled = False
        admin.totp_secret_enc = None
        await self._session.execute(
            delete(AdminBackupCode).where(AdminBackupCode.admin_id == admin.id),
        )
        await write_audit(
            self._session, action="admin.reset_mfa", actor=actor, actor_ip=ip,
            target_type="platform_admin", target_id=str(admin.id),
        )
        await self._session.commit()
        return _serialize(admin)

    async def resend_invite(self, admin_id: str, actor: Principal, ip: str | None) -> dict[str, Any]:
        admin = await self._get(admin_id)
        temp_password = passwords.generate_temp_password()
        admin.hashed_password = passwords.hash_password(temp_password)
        admin.failed_attempts = 0
        admin.locked_until = None

        email_sent = True
        email_error: str | None = None
        try:
            await self._email.send_admin_invite_mail(
                to_email=admin.email,
                full_name=admin.full_name or admin.email,
                temp_password=temp_password,
                role_label=_ROLE_LABELS.get(admin.role, admin.role),
            )
        except Exception as exc:  # noqa: BLE001
            email_sent = False
            email_error = str(getattr(exc, "detail", exc))[:200]

        await write_audit(
            self._session, action="admin.resend_invite", actor=actor, actor_ip=ip,
            target_type="platform_admin", target_id=str(admin.id),
            detail={"email_sent": email_sent},
        )
        await self._session.commit()

        result = _serialize(admin)
        result["email_sent"] = email_sent
        if not email_sent:
            result["temp_password"] = temp_password
            result["email_error"] = email_error
        return result

    async def delete(self, admin_id: str, actor: Principal, ip: str | None) -> None:
        admin = await self._get(admin_id)
        self._guard_not_self(admin, actor, "silmeyi")
        await self._guard_not_last_super(admin, "silmek")
        await write_audit(
            self._session, action="admin.delete", actor=actor, actor_ip=ip,
            target_type="platform_admin", target_id=str(admin.id),
            detail={"email": admin.email, "role": admin.role},
        )
        await self._session.delete(admin)
        await self._session.commit()


def _is_uuid(v: str) -> bool:
    try:
        uuid.UUID(str(v))
        return True
    except (ValueError, TypeError):
        return False
