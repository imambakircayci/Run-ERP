"""Platform admin auth orkestrasyonu (C1 Aşama 2).

login → (enroll|mfa) → access/refresh JWT; refresh rotation; logout; yedek kod.
Public şemada çalışır (platform_admins global). Bkz. docs/guvenlik/admin-auth-tasarim.md
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import backup_codes, step_up, totp
from app.core.auth.audit import write_audit
from app.core.auth.principal import Principal
from app.core.auth.passwords import (
    hash_password,
    validate_password_strength,
    verify_password,
)
from app.core.auth.tokens import (
    PURPOSE_ENROLL,
    PURPOSE_MFA,
    TYPE_CHALLENGE,
    TYPE_REFRESH,
    access_ttl_seconds,
    create_access_token,
    create_challenge_token,
    create_refresh_token,
    decode,
    refresh_ttl_seconds,
)
from app.core.auth import revocation
from app.core.config import get_settings
from app.core.constants import normalize_email
from app.core.encryption import decrypt_secret, encrypt_secret
from app.core.exceptions import (
    ERPException,
    ForbiddenError,
    InvalidCredentialsError,
    TokenInvalidError,
)
from app.models.platform_admin import AdminBackupCode, PlatformAdmin

_settings = get_settings()


def _now() -> datetime:
    return datetime.now(timezone.utc)


class PlatformAdminService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ── yardımcılar ──────────────────────────────────────────────────────────
    async def _get_by_email(self, email: str) -> PlatformAdmin | None:
        result = await self._session.execute(
            select(PlatformAdmin).where(
                func.lower(PlatformAdmin.email) == normalize_email(email),
            ),
        )
        return result.scalar_one_or_none()

    async def _get_by_id(self, admin_id: str) -> PlatformAdmin | None:
        try:
            pk = uuid.UUID(str(admin_id))
        except (ValueError, TypeError):
            return None
        return await self._session.get(PlatformAdmin, pk)

    @staticmethod
    def _principal(admin: PlatformAdmin) -> Principal:
        return Principal(id=str(admin.id), role=admin.role, email=admin.email)

    def _issue_tokens(self, admin: PlatformAdmin) -> dict[str, Any]:
        access, _ = create_access_token(str(admin.id), admin.role, admin.email)
        refresh, _ = create_refresh_token(str(admin.id), admin.role)
        return {
            "access_token": access,
            "refresh_token": refresh,
            "token_type": "bearer",
            "role": admin.role,
            "email": admin.email,
        }

    def _decode_challenge(self, token: str, expected_purpose: str) -> dict[str, Any]:
        try:
            payload = decode(token)
        except Exception:  # noqa: BLE001
            raise TokenInvalidError()
        if payload.get("type") != TYPE_CHALLENGE or payload.get("purpose") != expected_purpose:
            raise TokenInvalidError()
        return payload

    async def _consume_backup_code(self, admin: PlatformAdmin, code: str) -> bool:
        rows = (
            await self._session.execute(
                select(AdminBackupCode).where(
                    AdminBackupCode.admin_id == admin.id,
                    AdminBackupCode.used_at.is_(None),
                ),
            )
        ).scalars().all()
        for row in rows:
            if backup_codes.verify_code(code, row.code_hash):
                row.used_at = _now()
                return True
        return False

    # ── 1) login (parola) ────────────────────────────────────────────────────
    async def login(self, email: str, password: str, ip: str | None) -> dict[str, Any]:
        admin = await self._get_by_email(email)

        if not admin or not admin.is_active:
            await write_audit(
                self._session, action="login.fail", actor_ip=ip,
                detail={"email": normalize_email(email), "reason": "no_user_or_inactive"},
            )
            await self._session.commit()
            raise InvalidCredentialsError()

        if admin.locked_until and admin.locked_until > _now():
            await write_audit(
                self._session, action="login.fail", actor=self._principal(admin),
                actor_ip=ip, target_type="platform_admin", target_id=str(admin.id),
                detail={"reason": "locked"},
            )
            await self._session.commit()
            raise ForbiddenError("Hesap geçici olarak kilitli. Lütfen bir süre sonra tekrar deneyin.")

        if not verify_password(password, admin.hashed_password):
            admin.failed_attempts = (admin.failed_attempts or 0) + 1
            if admin.failed_attempts >= _settings.ADMIN_MAX_FAILED_ATTEMPTS:
                admin.locked_until = _now() + timedelta(minutes=_settings.ADMIN_LOCKOUT_MINUTES)
            await write_audit(
                self._session, action="login.fail", actor=self._principal(admin),
                actor_ip=ip, target_type="platform_admin", target_id=str(admin.id),
                detail={"reason": "bad_password", "attempts": admin.failed_attempts},
            )
            await self._session.commit()
            raise InvalidCredentialsError()

        # başarı → sayaç sıfırla
        admin.failed_attempts = 0
        admin.locked_until = None
        await self._session.commit()

        if admin.totp_enabled:
            return {
                "status": "mfa_required",
                "challenge_token": create_challenge_token(str(admin.id), PURPOSE_MFA),
            }
        return {
            "status": "enrollment_required",
            "challenge_token": create_challenge_token(str(admin.id), PURPOSE_ENROLL),
        }

    # ── 2a) enrollment (ilk kurulum: TOTP QR) ────────────────────────────────
    async def enroll_start(self, challenge_token: str) -> dict[str, Any]:
        payload = self._decode_challenge(challenge_token, PURPOSE_ENROLL)
        admin = await self._get_by_id(payload["sub"])
        if not admin or not admin.is_active:
            raise TokenInvalidError()

        secret = totp.new_secret()
        admin.totp_secret_enc = encrypt_secret(secret)  # beklemede; totp_enabled hâlâ False
        await self._session.commit()
        return {
            "secret": secret,
            "otpauth_uri": totp.provisioning_uri(secret, admin.email),
        }

    async def enroll_confirm(
        self, challenge_token: str, code: str, new_password: str, ip: str | None,
    ) -> dict[str, Any]:
        payload = self._decode_challenge(challenge_token, PURPOSE_ENROLL)
        admin = await self._get_by_id(payload["sub"])
        if not admin or not admin.is_active:
            raise TokenInvalidError()
        if not admin.totp_secret_enc:
            raise ERPException(status_code=400, detail="Önce kurulum başlatılmalı.")

        secret = decrypt_secret(admin.totp_secret_enc)
        if not secret or not totp.verify_code(secret, code):
            raise ForbiddenError("Doğrulama kodu geçersiz.")
        if not validate_password_strength(new_password):
            raise ForbiddenError(
                "Parola en az 8 karakter olmalı; küçük harf, büyük harf, rakam ve özel karakter içermelidir.",
            )

        admin.hashed_password = hash_password(new_password)
        admin.totp_enabled = True
        admin.failed_attempts = 0
        admin.locked_until = None
        admin.last_login_at = _now()
        admin.last_login_ip = ip

        # yedek kodları yenile
        await self._session.execute(
            delete(AdminBackupCode).where(AdminBackupCode.admin_id == admin.id),
        )
        codes = backup_codes.generate_codes(_settings.ADMIN_BACKUP_CODE_COUNT)
        for c in codes:
            self._session.add(
                AdminBackupCode(admin_id=admin.id, code_hash=backup_codes.hash_code(c)),
            )

        tokens_out = self._issue_tokens(admin)
        await write_audit(
            self._session, action="enroll.complete", actor=self._principal(admin),
            actor_ip=ip, target_type="platform_admin", target_id=str(admin.id),
        )
        await self._session.commit()
        return {**tokens_out, "backup_codes": codes}

    # ── 2b) mfa (TOTP veya yedek kod) ────────────────────────────────────────
    async def verify_mfa(self, challenge_token: str, code: str, ip: str | None) -> dict[str, Any]:
        payload = self._decode_challenge(challenge_token, PURPOSE_MFA)
        admin = await self._get_by_id(payload["sub"])
        if not admin or not admin.is_active or not admin.totp_enabled:
            raise TokenInvalidError()

        secret = decrypt_secret(admin.totp_secret_enc)
        ok = bool(secret) and totp.verify_code(secret, code)
        if not ok:
            ok = await self._consume_backup_code(admin, code)

        if not ok:
            await write_audit(
                self._session, action="login.fail", actor=self._principal(admin),
                actor_ip=ip, target_type="platform_admin", target_id=str(admin.id),
                detail={"reason": "bad_mfa"},
            )
            await self._session.commit()
            raise ForbiddenError("Doğrulama kodu geçersiz.")

        admin.last_login_at = _now()
        admin.last_login_ip = ip
        admin.failed_attempts = 0
        tokens_out = self._issue_tokens(admin)
        await write_audit(
            self._session, action="login.success", actor=self._principal(admin),
            actor_ip=ip, target_type="platform_admin", target_id=str(admin.id),
        )
        await self._session.commit()
        return tokens_out

    # ── 3) refresh (rotation) ────────────────────────────────────────────────
    async def refresh(self, refresh_token: str) -> dict[str, Any]:
        try:
            payload = decode(refresh_token)
        except Exception:  # noqa: BLE001
            raise TokenInvalidError()
        if payload.get("type") != TYPE_REFRESH:
            raise TokenInvalidError()
        if await revocation.is_revoked(payload.get("jti")):
            raise TokenInvalidError()

        admin = await self._get_by_id(payload.get("sub", ""))
        if not admin or not admin.is_active:
            raise InvalidCredentialsError()

        # eski refresh'i iptal et (rotation)
        await revocation.revoke_jti(payload["jti"], refresh_ttl_seconds())
        return self._issue_tokens(admin)

    # ── step-up (hassas işlem öncesi yeniden-TOTP) ───────────────────────────
    async def step_up(self, admin_id: str, code: str, ip: str | None) -> None:
        admin = await self._get_by_id(admin_id)
        if not admin or not admin.is_active or not admin.totp_enabled:
            raise TokenInvalidError()

        secret = decrypt_secret(admin.totp_secret_enc)
        ok = bool(secret) and totp.verify_code(secret, code)
        if not ok:
            ok = await self._consume_backup_code(admin, code)
        if not ok:
            await write_audit(
                self._session, action="step_up.fail", actor=self._principal(admin),
                actor_ip=ip, target_type="platform_admin", target_id=str(admin.id),
            )
            await self._session.commit()
            raise ForbiddenError("Doğrulama kodu geçersiz.")

        await step_up.mark_step_up(str(admin.id))
        await write_audit(
            self._session, action="step_up.success", actor=self._principal(admin),
            actor_ip=ip, target_type="platform_admin", target_id=str(admin.id),
        )
        await self._session.commit()

    # ── 4) logout ────────────────────────────────────────────────────────────
    async def logout(self, access_payload: dict[str, Any], refresh_token: str | None) -> None:
        access_jti = access_payload.get("jti")
        if access_jti:
            await revocation.revoke_jti(access_jti, access_ttl_seconds())
        if refresh_token:
            try:
                rp = decode(refresh_token)
                if rp.get("type") == TYPE_REFRESH and rp.get("jti"):
                    await revocation.revoke_jti(rp["jti"], refresh_ttl_seconds())
            except Exception:  # noqa: BLE001 — bozuk refresh'i sessiz geç
                pass
