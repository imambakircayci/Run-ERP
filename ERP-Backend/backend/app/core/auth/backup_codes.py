"""Tek kullanımlık yedek kodlar (authenticator kaybında kurtarma).

Üretimde düz kodlar bir kez kullanıcıya gösterilir; DB'de yalnız hash saklanır.
Doğrulamada sabit-zamanlı karşılaştırma için bcrypt kullanılır.
"""

from __future__ import annotations

import secrets

import bcrypt

_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # karışabilen 0/O/1/I çıkarıldı
_GROUP = 4
_GROUPS = 2  # "XXXX-XXXX"


def _one_code() -> str:
    raw = "".join(secrets.choice(_ALPHABET) for _ in range(_GROUP * _GROUPS))
    return "-".join(raw[i : i + _GROUP] for i in range(0, len(raw), _GROUP))


def generate_codes(count: int = 10) -> list[str]:
    """`count` adet düz yedek kod üretir (kullanıcıya bir kez gösterilir)."""
    return [_one_code() for _ in range(count)]


def hash_code(code: str) -> str:
    normalized = code.strip().upper().encode("utf-8")
    return bcrypt.hashpw(normalized, bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_code(code: str, code_hash: str) -> bool:
    try:
        return bcrypt.checkpw(code.strip().upper().encode("utf-8"), code_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False
