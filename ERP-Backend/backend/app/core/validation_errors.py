"""Doğrulama hatalarını destek personelinin okuyabileceği yapıya çevirir.

Sorun: FastAPI/Pydantic 422 yanıtı `detail` altında ham bir liste döndürür
(`{"type": "int_parsing", "loc": ["body", "quantity"], "input": "abc", ...}`).
Bu, denetim kaydına düz metin olarak yazıldığında destek personeli için okunaksızdır:
"hangi alan, hangi kural, kullanıcı ne göndermiş" soruları cevapsız kalır.

Bu modül aynı veriyi tek tip bir yapıya indirger:

    {"kind": "validation", "errors": [
        {"field": "quantity", "location": "body", "rule": "int_parsing",
         "message": "Tam sayıya çevrilemedi", "raw_message": "...", "input": "abc"}
    ]}

`input` değerleri **maskeleme süzgecinden geçer** — hatalı bir parola alanı
doğrulamaya takıldığında değeri kayda düşmemeli.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 7.
"""

from __future__ import annotations

from typing import Any

from app.core.masking import is_sensitive_key, mask_sensitive

KIND_VALIDATION = "validation"
KIND_BUSINESS = "business"
KIND_LOGIN = "login"

#: Pydantic v2 hata tipleri → destek personeli için Türkçe karşılık.
#: Listede olmayan tipler için Pydantic'in kendi (İngilizce) mesajı kullanılır.
_RULE_LABELS: dict[str, str] = {
    "missing": "Zorunlu alan gönderilmedi",
    "extra_forbidden": "Bilinmeyen alan gönderildi",
    "none_required": "Boş (null) olmalıydı",
    "string_type": "Metin bekleniyordu",
    "string_too_short": "Çok kısa",
    "string_too_long": "Çok uzun",
    "string_pattern_mismatch": "Beklenen biçime uymuyor",
    "dict_type": "Nesne (sözlük) bekleniyordu",
    "list_type": "Liste bekleniyordu",
    "bool_type": "Doğru/yanlış değeri bekleniyordu",
    "int_type": "Tam sayı bekleniyordu",
    "int_parsing": "Tam sayıya çevrilemedi",
    "float_type": "Ondalık sayı bekleniyordu",
    "float_parsing": "Sayıya çevrilemedi",
    "decimal_parsing": "Sayıya çevrilemedi",
    "decimal_max_places": "Ondalık basamak sayısı fazla",
    "greater_than": "Değer alt sınırın altında",
    "greater_than_equal": "Değer alt sınırın altında",
    "less_than": "Değer üst sınırın üstünde",
    "less_than_equal": "Değer üst sınırın üstünde",
    "uuid_parsing": "Geçerli bir kimlik (UUID) değil",
    "uuid_type": "Geçerli bir kimlik (UUID) değil",
    "date_parsing": "Geçerli bir tarih değil",
    "date_type": "Tarih bekleniyordu",
    "date_from_datetime_parsing": "Geçerli bir tarih değil",
    "date_from_datetime_inexact": "Tarih saat bilgisi de içeriyor",
    "datetime_parsing": "Geçerli bir tarih/saat değil",
    "datetime_type": "Tarih/saat bekleniyordu",
    "datetime_from_date_parsing": "Geçerli bir tarih/saat değil",
    "time_parsing": "Geçerli bir saat değil",
    "time_type": "Saat bekleniyordu",
    "decimal_type": "Sayı bekleniyordu",
    "decimal_whole_digits": "Tam kısım çok uzun",
    "url_parsing": "Geçerli bir adres (URL) değil",
    "url_type": "Adres (URL) bekleniyordu",
    "model_type": "Nesne bekleniyordu",
    "model_attributes_type": "Nesne bekleniyordu",
    "enum": "İzin verilen değerlerden biri olmalı",
    "literal_error": "İzin verilen değerlerden biri olmalı",
    "value_error": "Geçersiz değer",
    "json_invalid": "Gövde geçerli JSON değil",
}

#: Bu kurallarda Pydantic'in `input` alanı, HATALI ALANIN değeri değil ONU İÇEREN
#: NESNEnin tamamıdır. Kaydetmek hem anlamsız ("göndermediği alan için ne gönderdi?")
#: hem de her eksik alan başına tüm gövdeyi tekrarlayarak kaydı şişirir.
_RULES_WITHOUT_INPUT = frozenset({"missing", "extra_forbidden"})

#: Tek bir hatalı değerin kayda geçen azami uzunluğu.
_MAX_INPUT_CHARS = 200
#: Tek istekte kaydedilecek azami hata sayısı (kötü niyetli dev gövdeler şişirmesin).
_MAX_ERRORS = 25


def _split_location(loc: Any) -> tuple[str, str]:
    """Pydantic `loc` demetini (kaynak, alan yolu) olarak ayırır.

    `["body", "lines", 0, "quantity"]` → ("body", "lines[0].quantity")
    """
    if not isinstance(loc, (list, tuple)) or not loc:
        return "", str(loc) if loc else ""

    parts = list(loc)
    source = str(parts[0]) if str(parts[0]) in {"body", "query", "path", "header", "cookie"} else ""
    rest = parts[1:] if source else parts

    field = ""
    for part in rest:
        if isinstance(part, int):
            field += f"[{part}]"
        else:
            field = f"{field}.{part}" if field else str(part)
    return source, field or "(gövde)"


def _mask_input(field: str, value: Any) -> Any:
    """Hatalı değeri kayda uygun hale getirir; hassas alanlarda değeri hiç yazmaz."""
    if value is None:
        return None
    # Alan adının SON parçasına bakılır: "user.password" → "password".
    leaf = field.rsplit(".", 1)[-1].split("[", 1)[0]
    if leaf and is_sensitive_key(leaf):
        return "***"

    masked = mask_sensitive(value)
    if isinstance(masked, str) and len(masked) > _MAX_INPUT_CHARS:
        return masked[:_MAX_INPUT_CHARS] + "…"
    return masked


def normalize_validation_errors(detail: Any) -> dict[str, Any] | None:
    """FastAPI 422 `detail` listesini yapısal hata dökümüne çevirir."""
    if not isinstance(detail, list) or not detail:
        return None

    errors: list[dict[str, Any]] = []
    for item in detail[:_MAX_ERRORS]:
        if not isinstance(item, dict):
            continue
        rule = str(item.get("type") or "")
        source, field = _split_location(item.get("loc"))
        raw_message = str(item.get("msg") or "")

        entry: dict[str, Any] = {
            "field": field,
            "location": source,
            "rule": rule,
            "message": _RULE_LABELS.get(rule, raw_message),
        }
        if rule not in _RULES_WITHOUT_INPUT:
            entry["input"] = _mask_input(field, item.get("input"))
        # Türkçeleştirilmiş mesaj varsa özgün metni de sakla (kural tam olarak neydi).
        if entry["message"] != raw_message and raw_message:
            entry["raw_message"] = raw_message
        errors.append(entry)

    if not errors:
        return None

    payload: dict[str, Any] = {"kind": KIND_VALIDATION, "errors": errors}
    if len(detail) > _MAX_ERRORS:
        payload["truncated"] = len(detail) - _MAX_ERRORS
    return payload


def summarize(payload: dict[str, Any] | None) -> str | None:
    """Liste ekranlarında tek satırda gösterilecek özet."""
    if not payload or payload.get("kind") != KIND_VALIDATION:
        return None
    errors = payload.get("errors") or []
    if not errors:
        return None

    head = ", ".join(f"{e['field']}: {e['message']}" for e in errors[:3])
    if len(errors) > 3:
        head += f" (+{len(errors) - 3} alan daha)"
    return head
