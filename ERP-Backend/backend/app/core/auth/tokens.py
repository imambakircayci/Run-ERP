"""Admin JWT üretimi/çözümü — access / refresh / challenge (mfa|enroll).

Mevcut JWT_SECRET_KEY ile imzalanır ama admin token'ları ayrı `type` taşır; böylece
kullanıcı (get_current_user) akışıyla karışmaz. Her access/refresh benzersiz `jti` taşır
(iptal/rotation için — bkz. revocation.py).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt

from app.core.config import get_settings

_settings = get_settings()

TYPE_ACCESS = "admin_access"
TYPE_REFRESH = "admin_refresh"
TYPE_CHALLENGE = "admin_challenge"

PURPOSE_MFA = "mfa"
PURPOSE_ENROLL = "enroll"


def _encode(payload: dict[str, Any]) -> str:
    return jwt.encode(payload, _settings.JWT_SECRET_KEY, algorithm=_settings.JWT_ALGORITHM)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def create_access_token(admin_id: str, role: str, email: str) -> tuple[str, str]:
    jti = str(uuid.uuid4())
    exp = _now() + timedelta(minutes=_settings.ADMIN_ACCESS_TOKEN_EXPIRE_MINUTES)
    token = _encode(
        {"sub": str(admin_id), "role": role, "email": email,
         "type": TYPE_ACCESS, "jti": jti, "exp": exp},
    )
    return token, jti


def create_refresh_token(admin_id: str, role: str) -> tuple[str, str]:
    jti = str(uuid.uuid4())
    exp = _now() + timedelta(hours=_settings.ADMIN_REFRESH_TOKEN_EXPIRE_HOURS)
    token = _encode(
        {"sub": str(admin_id), "role": role, "type": TYPE_REFRESH, "jti": jti, "exp": exp},
    )
    return token, jti


def create_challenge_token(admin_id: str, purpose: str) -> str:
    """login sonrası ara token: mfa doğrulaması ya da ilk kurulum (enroll) için."""
    exp = _now() + timedelta(minutes=_settings.ADMIN_CHALLENGE_TOKEN_EXPIRE_MINUTES)
    return _encode(
        {"sub": str(admin_id), "type": TYPE_CHALLENGE, "purpose": purpose, "exp": exp},
    )


def decode(token: str) -> dict[str, Any]:
    """Token'ı çözer/doğrular. Süre dolmuş/bozuksa jwt.PyJWTError fırlatır."""
    return jwt.decode(
        token, _settings.JWT_SECRET_KEY, algorithms=[_settings.JWT_ALGORITHM],
    )


def refresh_ttl_seconds() -> int:
    return _settings.ADMIN_REFRESH_TOKEN_EXPIRE_HOURS * 3600


def access_ttl_seconds() -> int:
    return _settings.ADMIN_ACCESS_TOKEN_EXPIRE_MINUTES * 60
