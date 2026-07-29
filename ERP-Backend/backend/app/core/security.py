import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt

from app.core.config import get_settings
from app.core.exceptions import PasswordTooLongError

_settings = get_settings()

_PASSWORD_PATTERN = re.compile(
    r"^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':\"\\|,.<>\/?])"
    r".{8,128}$",
)

#: bcrypt'in algoritmik sınırı. KARAKTER DEĞİL **BAYT** sayılır.
#:
#: Bu ayrım Türkçe için kritiktir: ş, ğ, ü, ö, ç, İ gibi harfler UTF-8'de 2 bayt tutar,
#: yani 45 karakterlik bir Türkçe parola 87 bayt edip sınırı aşabilir. Sınır aşıldığında
#: bcrypt `ValueError` fırlatır; bu, canlıda kimlik doğrulaması gerektirmeyen giriş
#: uçlarında 500'e dönüşüyordu (destek portalı hata kaydıyla tespit edildi).
BCRYPT_MAX_PASSWORD_BYTES = 72


def exceeds_bcrypt_limit(password: str) -> bool:
    return len(password.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES


def hash_password(password: str) -> str:
    """Parolayı hash'ler. Sınırı aşan parola için ham `ValueError` yerine tipli hata."""
    if exceeds_bcrypt_limit(password):
        raise PasswordTooLongError()
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    """Parolayı doğrular. Sınırı aşan girdi 500 ÜRETMEZ, sessizce eşleşmez.

    Sınırı aşan bir parola hiçbir zaman hash'lenemediğinden kayıtlı bir parolayla
    eşleşmesi de imkânsızdır; doğru davranış "geçersiz kimlik bilgileri"dir.
    """
    if exceeds_bcrypt_limit(plain):
        return False
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except ValueError:
        # Bozuk/eski biçimli hash — kilitlenmek yerine reddet.
        return False


def validate_password_strength(password: str) -> bool:
    """Şifrenin karmaşıklık kurallarına uygunluğunu kontrol eder.

    En az 1 küçük harf, 1 büyük harf, 1 rakam, 1 özel karakter, 8-128 karakter ve
    bcrypt'in 72 baytlık sınırı. Bayt kontrolü olmadan kullanıcı geçerli sayılan bir
    parola belirleyip ardından kayıt/giriş sırasında 500 alıyordu.
    """
    if exceeds_bcrypt_limit(password):
        return False
    return bool(_PASSWORD_PATTERN.match(password))


def standard_claims(now: datetime) -> dict[str, Any]:
    """Aşama 5 — her token'a eklenen standart claim'ler (iat/nbf/iss/aud).

    Destek oturumu token'ı (app.core.auth.support_tokens) da aynı claim setini kullanır;
    böylece `decode_token` tek bir doğrulama yolundan geçer.
    """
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
        **payload, **standard_claims(now), "exp": expire,
        "type": "access", "jti": str(uuid.uuid4()),
    }
    return jwt.encode(data, _settings.JWT_SECRET_KEY, algorithm=_settings.JWT_ALGORITHM)


def create_refresh_token(payload: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=_settings.REFRESH_TOKEN_EXPIRE_DAYS)
    data = {
        **payload, **standard_claims(now), "exp": expire,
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
