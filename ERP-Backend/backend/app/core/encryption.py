"""Hassas alanların (NES API anahtarı, parola) veritabanında şifreli saklanması.

Anahtar ortam değişkeninden ayrıca istenmez; mevcut platform sırrı
`JWT_SECRET_KEY`'den deterministik olarak türetilir (SHA-256 → 32 bayt → urlsafe
base64). Böylece NES kimlik bilgileri için `.env`'de hiçbir şey tutulmaz; her şey
tenant şemasındaki `ebelge_settings` satırında (şifreli) saklanır.
"""

from __future__ import annotations

import base64
import hashlib
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


@lru_cache
def _fernet() -> Fernet:
    secret = get_settings().JWT_SECRET_KEY.encode("utf-8")
    key = base64.urlsafe_b64encode(hashlib.sha256(secret).digest())
    return Fernet(key)


def encrypt_secret(plaintext: str) -> str:
    """Düz metni şifreler (saklanabilir ASCII token döner)."""
    return _fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str | None) -> str | None:
    """Şifreli değeri çözer; boş ya da bozuk token için None döner."""
    if not ciphertext:
        return None
    try:
        return _fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return None
