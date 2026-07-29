"""Hassas alan maskeleme — denetim ve hata kayıtları için ortak süzgeç.

`activity_log.request_body`, `error_log.request_body` ve Sentry gönderimleri aynı
fonksiyondan geçer: parola, token, kart/IBAN gibi alanlar hiçbir zaman diske yazılmaz.

Tasarım kararı: **anahtar adına** bakılır, değere değil. Değer tabanlı sezgisel tarama
(ör. "JWT'ye benziyor mu?") hem yavaş hem yanıltıcıdır; anahtar adı listesi ise
öngörülebilir ve test edilebilir.
"""

from __future__ import annotations

import json
import re
from typing import Any

MASK = "***"

#: Anahtar adının HERHANGİ bir yerinde geçerse maskelenir.
_SENSITIVE_SUBSTRINGS = re.compile(
    r"password|passwd|secret|token|apikey|api_key|authorization|credential"
    r"|private_key|cvv|cvc|card_number|cardnumber|iban|hashed",
    re.IGNORECASE,
)

#: Anahtar adının TAMAMI eşleşirse maskelenir (kısa ve yaygın kelimeler; `code` gibi
#: ERP'de her yerde geçen adları yanlışlıkla maskelememek için tam eşleşme şart).
_SENSITIVE_EXACT = frozenset(
    {"otp", "pin", "pass", "totp", "mfa_code", "backup_code", "recovery_code", "cookie"},
)

#: Tek bir metin alanının kayda geçen azami uzunluğu (base64 dosya içeriği vb. şişirmesin).
_MAX_STRING_LEN = 500
_MAX_DEPTH = 8
_MAX_LIST_ITEMS = 50


def is_sensitive_key(key: str) -> bool:
    lowered = key.strip().lower()
    return lowered in _SENSITIVE_EXACT or bool(_SENSITIVE_SUBSTRINGS.search(lowered))


def mask_sensitive(value: Any, _depth: int = 0) -> Any:
    """Sözlük/liste ağacını özyinelemeli tarar; hassas anahtarların değerini `***` yapar.

    Ayrıca aşırı uzun metinleri ve çok elemanlı listeleri kırpar — kayıt tablosu
    kullanıcı girdisiyle şişirilememeli.
    """
    if _depth > _MAX_DEPTH:
        return "<derinlik sınırı>"

    if isinstance(value, dict):
        masked: dict[str, Any] = {}
        for key, item in value.items():
            key_str = str(key)
            masked[key_str] = MASK if is_sensitive_key(key_str) else mask_sensitive(item, _depth + 1)
        return masked

    if isinstance(value, (list, tuple)):
        items = [mask_sensitive(item, _depth + 1) for item in list(value)[:_MAX_LIST_ITEMS]]
        if len(value) > _MAX_LIST_ITEMS:
            items.append(f"<+{len(value) - _MAX_LIST_ITEMS} kayıt daha>")
        return items

    if isinstance(value, str) and len(value) > _MAX_STRING_LEN:
        return value[:_MAX_STRING_LEN] + "…<kırpıldı>"

    return value


def body_snapshot(body_bytes: bytes, total_bytes: int) -> dict[str, Any] | None:
    """Yakalanan ham JSON gövdeyi JSONB'ye yazılabilir, maskeli bir sözlüğe çevirir.

    Hem aktivite hem hata kaydı aynı gösterimi kullanır ki destek ekranında iki kayıt
    yan yana okunabilsin. Kırpılmış/ayrıştırılamayan gövdeler sessizce yutulmaz;
    ne olduğu işaretlenir.
    """
    if not body_bytes:
        return None

    if total_bytes > len(body_bytes):
        return {"_truncated": True, "_bytes": total_bytes}

    try:
        parsed = json.loads(body_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {"_unparsable": True, "_bytes": total_bytes}

    masked = mask_sensitive(parsed)
    # Üst düzey dizi/skaler gövdeler de JSONB sütununa yazılabilsin diye sarmalanır.
    return masked if isinstance(masked, dict) else {"_body": masked}
