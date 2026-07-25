"""Parola ilkelleri — mevcut app.core.security üzerine ince bir katman.

Auth çekirdeğinin tek kapısı burası olsun diye toplanır (ileride tenant tarafı da
buradan tüketir). Ek olarak geçici parola üretimi sağlar (bootstrap / sıfırlama).
"""

from __future__ import annotations

import secrets
import string

from app.core.security import (
    hash_password,
    validate_password_strength,
    verify_password,
)

__all__ = [
    "hash_password",
    "verify_password",
    "validate_password_strength",
    "generate_temp_password",
]

# Şifre güç deseni (küçük+büyük+rakam+özel) karşılansın diye küme.
_LOWER = "abcdefghijkmnpqrstuvwxyz"  # karışabilen l/o çıkarıldı
_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
_DIGITS = "23456789"
_SPECIAL = "!@#$%^&*()-_=+"


def generate_temp_password(length: int = 16) -> str:
    """Şifre güç kurallarını (validate_password_strength) garanti eden rastgele parola."""
    length = max(length, 12)
    pools = (_LOWER, _UPPER, _DIGITS, _SPECIAL)
    # Her kümeden en az bir karakter (kural gereği), kalanı karışık.
    chars = [secrets.choice(pool) for pool in pools]
    all_chars = _LOWER + _UPPER + _DIGITS + _SPECIAL
    chars += [secrets.choice(all_chars) for _ in range(length - len(chars))]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)
