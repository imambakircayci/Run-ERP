"""Sentry entegrasyonu — TAMAMEN İSTEĞE BAĞLI.

`SENTRY_DSN` boşsa (varsayılan) hiçbir şey kurulmaz, hiçbir veri dışarı çıkmaz; sistem
yalnız kendi `error_log` tablosuyla çalışır. DSN verildiğinde hatalar ek olarak Sentry'ye
gönderilir (gruplama, alarm, kaynak haritası oradan gelir).

Gizlilik: `send_default_pii=False` ve `before_send` içinde ek maskeleme uygulanır —
istek gövdesi, çerezler ve başlıklar dış servise ham gitmez.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 2.
"""

from __future__ import annotations

import logging
from typing import Any

from app.core.config import get_settings
from app.core.masking import is_sensitive_key

logger = logging.getLogger(__name__)

_settings = get_settings()
_initialized = False


def _scrub_event(event: dict[str, Any], _hint: dict[str, Any]) -> dict[str, Any]:
    """Sentry'ye gitmeden önce hassas alanları temizler."""
    request = event.get("request")
    if isinstance(request, dict):
        request.pop("cookies", None)
        request.pop("data", None)  # gövde bizde zaten maskeli olarak duruyor
        headers = request.get("headers")
        if isinstance(headers, dict):
            request["headers"] = {
                key: ("***" if is_sensitive_key(key) else value)
                for key, value in headers.items()
            }
    return event


def init_sentry() -> bool:
    """Uygulama açılışında çağrılır. Kuruldu mu bilgisini döndürür."""
    global _initialized
    if _initialized or not _settings.SENTRY_DSN:
        return _initialized

    try:
        import sentry_sdk
        from sentry_sdk.integrations.fastapi import FastApiIntegration
        from sentry_sdk.integrations.starlette import StarletteIntegration
    except ImportError:
        logger.warning("SENTRY_DSN verildi ama sentry-sdk kurulu değil; Sentry devre dışı.")
        return False

    sentry_sdk.init(
        dsn=_settings.SENTRY_DSN,
        environment=_settings.SENTRY_ENVIRONMENT or None,
        release=_settings.VERSION,
        send_default_pii=False,
        traces_sample_rate=_settings.SENTRY_TRACES_SAMPLE_RATE,
        before_send=_scrub_event,
        integrations=[StarletteIntegration(), FastApiIntegration()],
    )
    _initialized = True
    logger.info("Sentry etkin (environment=%s).", _settings.SENTRY_ENVIRONMENT)
    return True


def capture_exception(exc: BaseException, context: dict[str, Any] | None = None) -> str | None:
    """Hatayı Sentry'ye gönderir; kapalıysa None döner."""
    if not _initialized:
        return None

    import sentry_sdk

    with sentry_sdk.new_scope() as scope:
        for key in ("request_id", "tenant_id", "route_template"):
            value = (context or {}).get(key)
            if value:
                scope.set_tag(key, str(value))
        return sentry_sdk.capture_exception(exc)
