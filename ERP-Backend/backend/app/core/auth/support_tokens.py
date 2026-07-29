"""Destek oturumu (impersonation) token'ı.

Tasarımın en kritik parçası: destek token'ı **normal kullanıcı token'ından ayırt
edilebilir** olmalıdır. Aksi halde admin'in müşteri adına yaptığı işlem, müşterinin
kendi işleminden ayrılamaz ve denetim izi güvenilmez hale gelir.

Bunun için:
  * `type` = `support_access` (normal kullanıcıda `access`),
  * `act` = gerçek aktör (RFC 8693 "actor" claim deseni) — hangi admin,
  * `sid` = `support_sessions` kaydının kimliği — DB'den anlık doğrulanır,
  * **refresh YOKTUR** — süre dolarsa yeni sebep + yeni step-up ile yeni oturum açılır.

İmza ve standart claim'ler kullanıcı token'larıyla aynıdır; böylece `decode_token`
tek doğrulama yolundan geçer.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 4.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt

from app.core.config import get_settings
from app.core.security import standard_claims

_settings = get_settings()

TYPE_SUPPORT_ACCESS = "support_access"

#: Destek token'ıyla ÇAĞRILAMAYAN yollar (önek eşleşmesi).
#:
#: "Tam yetki" kararı iş işlemleri içindir; kimlik/kimlik-bilgisi uçları hariçtir.
#: Amaç yetkiyi kısmak değil, destek personelinin müşteri hesabını KALICI olarak
#: devralmasını (parolayı değiştirip kilitlemek, e-postayı kendine almak) engellemektir.
SUPPORT_FORBIDDEN_PATHS: tuple[str, ...] = (
    "/api/v1/users/me/change-password",
    "/api/v1/users/me/email-change",
    "/api/v1/users/me/send-email-verification",
    "/api/v1/users/me/verify-email",
    "/api/v1/users/me/logout-all-sessions",
    "/api/v1/auth/refresh",
    "/api/v1/auth/forgot-password",
    "/api/v1/auth/reset-password",
)


def is_forbidden_for_support(path: str) -> bool:
    return any(path.startswith(prefix) for prefix in SUPPORT_FORBIDDEN_PATHS)


def support_session_ttl_seconds() -> int:
    return _settings.SUPPORT_SESSION_EXPIRE_MINUTES * 60


def create_support_access_token(
    *,
    session_id: uuid.UUID | str,
    tenant_id: uuid.UUID | str,
    target_user_id: uuid.UUID | str,
    target_email: str,
    token_version: int,
    admin_id: str,
    admin_email: str | None,
) -> tuple[str, str, datetime]:
    """Destek access token'ı üretir. Dönen: (token, jti, expires_at)."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=_settings.SUPPORT_SESSION_EXPIRE_MINUTES)
    jti = str(uuid.uuid4())

    payload: dict[str, Any] = {
        **standard_claims(now),
        "sub": str(target_user_id),
        "tenant_id": str(tenant_id),
        "email": target_email,
        # Kullanıcının oturum çağı: parolası değişirse/oturumları kapatılırsa destek
        # token'ı da geçersiz olur (get_current_user tv kontrolü).
        "tv": token_version,
        "type": TYPE_SUPPORT_ACCESS,
        "jti": jti,
        "exp": expires_at,
        "sid": str(session_id),
        "act": {"sub": str(admin_id), "email": admin_email},
    }
    token = jwt.encode(payload, _settings.JWT_SECRET_KEY, algorithm=_settings.JWT_ALGORITHM)
    return token, jti, expires_at
