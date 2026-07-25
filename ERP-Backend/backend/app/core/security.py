import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt

from app.core.config import get_settings

_settings = get_settings()

_PASSWORD_PATTERN = re.compile(
    r"^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':\"\\|,.<>\/?])"
    r".{8,128}$",
)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


def validate_password_strength(password: str) -> bool:
    """Şifrenin karmaşıklık kurallarına uygunluğunu kontrol eder.

    En az 1 küçük harf, 1 büyük harf, 1 rakam, 1 özel karakter ve 8-128 uzunluk.
    """
    return bool(_PASSWORD_PATTERN.match(password))


def _standard_claims(now: datetime) -> dict[str, Any]:
    """Aşama 5 — her token'a eklenen standart claim'ler (iat/nbf/iss/aud)."""
    return {
        "iat": now,
        "nbf": now,
        "iss": _settings.JWT_ISSUER,
        "aud": _settings.JWT_AUDIENCE,
    }


def create_access_token(payload: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=_settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    # Her token benzersiz `jti` taşır → sunucu-tarafı iptal (denylist) mümkün olur.
    data = {
        **payload, **_standard_claims(now), "exp": expire,
        "type": "access", "jti": str(uuid.uuid4()),
    }
    return jwt.encode(data, _settings.JWT_SECRET_KEY, algorithm=_settings.JWT_ALGORITHM)


def create_refresh_token(payload: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=_settings.REFRESH_TOKEN_EXPIRE_DAYS)
    data = {
        **payload, **_standard_claims(now), "exp": expire,
        "type": "refresh", "jti": str(uuid.uuid4()),
    }
    return jwt.encode(data, _settings.JWT_SECRET_KEY, algorithm=_settings.JWT_ALGORITHM)


def decode_token(token: str) -> dict[str, Any]:
    """Token'ı çözer ve sıkı doğrular (imza, exp, nbf, iat + iss/aud).

    Geçiş toleransı: `iss`/`aud` yalnız token'da **varsa** doğrulanır; Aşama 5 öncesi
    üretilmiş (bu claim'leri taşımayan) token'lar kabul edilir. Böylece deploy'da mevcut
    oturumlar kırılmaz. `exp/nbf/iat` PyJWT tarafından (varsa) otomatik doğrulanır.
    """
    payload = jwt.decode(
        token,
        _settings.JWT_SECRET_KEY,
        algorithms=[_settings.JWT_ALGORITHM],
        leeway=_settings.JWT_LEEWAY_SECONDS,
        # aud'u PyJWT değil biz doğrularız (varsa) — yoksa eski token'ları kırmasın.
        options={"require": ["exp"], "verify_aud": False},
    )
    iss = payload.get("iss")
    if iss is not None and iss != _settings.JWT_ISSUER:
        raise jwt.InvalidIssuerError("Geçersiz iss")
    aud = payload.get("aud")
    if aud is not None and aud != _settings.JWT_AUDIENCE:
        raise jwt.InvalidAudienceError("Geçersiz aud")
    return payload


def user_access_ttl_seconds() -> int:
    """Access token'ın denylist'te tutulacağı süre (kalan ömrü aşmaz)."""
    return _settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60


def user_refresh_ttl_seconds() -> int:
    return _settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400
