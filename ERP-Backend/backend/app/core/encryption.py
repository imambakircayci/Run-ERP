"""Hassas alanların (NES API anahtarı, parola) veritabanında şifreli saklanması.

M4 — anahtar ayrıştırma: Şifreleme anahtarı artık JWT_SECRET_KEY'e bağımlı DEĞİL.
Ayrı bir `DATA_ENCRYPTION_KEY` ortam değişkeni kullanılır. Böylece JWT sırrı sızsa/döndürülse
bile e-Belge kredileri etkilenmez (ve tersi).

Geriye uyum (MultiFernet): Mevcut ciphertext JWT_SECRET_KEY'den türetilen anahtarla
şifrelenmişti. MultiFernet ile:
  - ŞİFRELEME her zaman LİSTENİN İLK anahtarıyla yapılır (birincil).
  - ÇÖZME sırayla tüm anahtarları dener.

Durumlar:
  - DATA_ENCRYPTION_KEY tanımlı → birincil = DATA türevli (yeni yazımlar); yedek = JWT türevli
    (eski veriyi çözer). Mevcut kayıtlar bir sonraki yazımda otomatik DATA anahtarına geçer
    (ya da tek seferlik re-encrypt script'i ile). Sonra JWT_SECRET_KEY serbestçe döndürülebilir.
  - DATA_ENCRYPTION_KEY boş → yalnız JWT türevli (eski davranış) — deploy'da kesinti olmaz.
"""

from __future__ import annotations

import base64
import hashlib
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken, MultiFernet

from app.core.config import get_settings


def _fernet_from(secret: str) -> Fernet:
    """Bir sırdan deterministik Fernet anahtarı (SHA-256 → 32 bayt → urlsafe base64)."""
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode("utf-8")).digest())
    return Fernet(key)


@lru_cache
def _cipher() -> MultiFernet:
    settings = get_settings()
    jwt_fernet = _fernet_from(settings.JWT_SECRET_KEY)  # eski/geçiş anahtarı (çözme yedeği)

    data_key = (settings.DATA_ENCRYPTION_KEY or "").strip()
    if data_key:
        # Yeni bağımsız anahtar birincil (şifreleme); eski JWT anahtarı yalnız çözme için.
        return MultiFernet([_fernet_from(data_key), jwt_fernet])

    # DATA_ENCRYPTION_KEY yok → eski davranış (JWT türevli) — geriye tam uyum.
    return MultiFernet([jwt_fernet])


def encrypt_secret(plaintext: str) -> str:
    """Düz metni şifreler (saklanabilir ASCII token döner) — birincil anahtarla."""
    return _cipher().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str | None) -> str | None:
    """Şifreli değeri çözer (tüm anahtarları dener); boş ya da bozuk token için None döner."""
    if not ciphertext:
        return None
    try:
        return _cipher().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return None
