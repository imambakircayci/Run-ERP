import re
import secrets
import string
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


def generate_secure_password(length: int = 16) -> str:
    """Şifre politikasına uygun rastgele şifre üretir."""
    lower = string.ascii_lowercase
    upper = string.ascii_uppercase
    digits = string.digits
    special = "!@#$%^&*()_+-="

    password_chars: list[str] = [
        secrets.choice(lower),
        secrets.choice(upper),
        secrets.choice(digits),
        secrets.choice(special),
    ]

    all_chars = lower + upper + digits + special
    for _ in range(length - len(password_chars)):
        password_chars.append(secrets.choice(all_chars))

    # Fisher-Yates shuffle via secrets
    for i in range(len(password_chars) - 1, 0, -1):
        j = secrets.randbelow(i + 1)
        password_chars[i], password_chars[j] = password_chars[j], password_chars[i]

    return "".join(password_chars)


def create_access_token(payload: dict[str, Any]) -> str:
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=_settings.ACCESS_TOKEN_EXPIRE_MINUTES,
    )
    data = {**payload, "exp": expire, "type": "access"}
    return jwt.encode(data, _settings.JWT_SECRET_KEY, algorithm=_settings.JWT_ALGORITHM)


def create_refresh_token(payload: dict[str, Any]) -> str:
    expire = datetime.now(timezone.utc) + timedelta(
        days=_settings.REFRESH_TOKEN_EXPIRE_DAYS,
    )
    data = {**payload, "exp": expire, "type": "refresh"}
    return jwt.encode(data, _settings.JWT_SECRET_KEY, algorithm=_settings.JWT_ALGORITHM)


def decode_token(token: str) -> dict[str, Any]:
    return jwt.decode(
        token,
        _settings.JWT_SECRET_KEY,
        algorithms=[_settings.JWT_ALGORITHM],
    )
