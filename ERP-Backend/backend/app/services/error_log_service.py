"""Hata kaydı servisi — `public.error_log`'a yazan tek giriş noktası.

İki kaynak vardır:
  * `record_server_error` — işlenmemiş sunucu hataları (global exception handler),
  * `record_client_error` — tarayıcıdan bildirilen ön yüz hataları.

Kayıt yazımı **asla** isteği düşürmez: hata kaydının kendisi patlarsa yalnız log'a yazılır.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 2.
"""

from __future__ import annotations

import hashlib
import logging
import traceback
import uuid
from typing import Any

from starlette.requests import Request

from app.core.masking import body_snapshot, mask_sensitive
from app.core.screen_catalog import sanitize_screen_path
from app.db.session import AsyncSessionFactory
from app.models.error_log import (
    LEVEL_ERROR,
    SOURCE_BACKEND,
    SOURCE_FRONTEND,
    ErrorLog,
)

logger = logging.getLogger(__name__)

_MAX_STACK_CHARS = 20_000
#: Yığındaki "bize ait" çerçeveleri kütüphane çerçevelerinden ayıran yol işareti.
_APP_PATH_MARKER = "/app/"


def _as_uuid(value: Any) -> uuid.UUID | None:
    if isinstance(value, uuid.UUID):
        return value
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def _app_frame(exc: BaseException) -> str:
    """Yığındaki en derin UYGULAMA çerçevesi — parmak izini kütüphane içine kaydırmamak için.

    Kütüphane çerçeveleri (sqlalchemy, starlette…) aynı hatanın farklı sürümlerde farklı
    gruplanmasına yol açar; bizim dosyamız daha kararlı bir gruplama anahtarıdır.
    """
    frames = traceback.extract_tb(exc.__traceback__)
    for frame in reversed(frames):
        normalized = frame.filename.replace("\\", "/")
        if _APP_PATH_MARKER in normalized:
            # Mutlak yol makineden makineye değişir; paket-içi göreli yolu kullanırız.
            relative = normalized.rsplit(_APP_PATH_MARKER, 1)[-1]
            return f"app/{relative}:{frame.name}"
    if frames:
        last_file = frames[-1].filename.replace("\\", "/").rsplit("/", 1)[-1]
        return f"{last_file}:{frames[-1].name}"
    return "?"


def build_fingerprint(*parts: str | None) -> str:
    """Aynı hatayı gruplayan kararlı anahtar (satır numarası KULLANILMAZ — kod kaydıkça değişir)."""
    raw = "|".join(part or "" for part in parts)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


async def _persist(record: ErrorLog) -> None:
    try:
        async with AsyncSessionFactory() as session:
            session.add(record)
            await session.commit()
    except Exception:  # pragma: no cover — hata kaydı yazımı isteği düşürmemeli
        logger.exception("error_log yazılamadı: %s", record.message[:200])


def _request_context(request: Request | None) -> dict[str, Any]:
    if request is None:
        return {}
    state: dict[str, Any] = request.scope.get("state") or {}
    route = request.scope.get("route")
    captured: bytearray = state.get("_captured_body") or bytearray()
    meta: dict[str, Any] = state.get("_captured_body_meta") or {}

    return {
        "request_id": state.get("request_id"),
        "tenant_id": _as_uuid(state.get("tenant_id")),
        "user_id": _as_uuid(state.get("actor_user_id")),
        "user_email": state.get("actor_email"),
        "method": request.method,
        "path": str(request.url.path)[:512],
        "screen_path": sanitize_screen_path(request.headers.get("x-screen-path")),
        "route_template": getattr(route, "path", None),
        "request_body": body_snapshot(bytes(captured), int(meta.get("total") or len(captured))),
        "user_agent": (request.headers.get("user-agent") or None),
    }


async def record_server_error(
    request: Request | None,
    exc: BaseException,
    *,
    http_status: int = 500,
    error_code: str | None = None,
) -> str | None:
    """İşlenmemiş bir sunucu hatasını kaydeder; Sentry açıksa oraya da gönderir.

    Dönen değer: `request_id` (kullanıcıya gösterilecek destek kodu).
    """
    context = _request_context(request)
    exc_type = type(exc).__name__
    stack = "".join(
        traceback.format_exception(type(exc), exc, exc.__traceback__),
    )[:_MAX_STACK_CHARS]

    record = ErrorLog(
        request_id=context.get("request_id"),
        tenant_id=context.get("tenant_id"),
        user_id=context.get("user_id"),
        user_email=context.get("user_email"),
        source=SOURCE_BACKEND,
        level=LEVEL_ERROR,
        http_status=http_status,
        error_code=error_code,
        exc_type=exc_type[:128],
        message=(str(exc) or exc_type)[:4000],
        stack_trace=stack,
        method=context.get("method"),
        path=context.get("path"),
        screen_path=context.get("screen_path"),
        request_body=context.get("request_body"),
        user_agent=(context.get("user_agent") or None),
        fingerprint=build_fingerprint(
            SOURCE_BACKEND, exc_type, context.get("route_template"), _app_frame(exc),
        ),
        sentry_event_id=_send_to_sentry(exc, context),
    )
    await _persist(record)
    return context.get("request_id")


async def record_client_error(
    *,
    message: str,
    stack: str | None,
    path: str | None,
    request_id: str | None,
    component: str | None,
    tenant_id: Any,
    user_id: Any,
    user_email: str | None,
    user_agent: str | None,
    screen_path: str | None = None,
    extra: dict[str, Any] | None = None,
) -> None:
    """Tarayıcıdan bildirilen ön yüz hatasını kaydeder."""
    record = ErrorLog(
        request_id=request_id,
        tenant_id=_as_uuid(tenant_id),
        user_id=_as_uuid(user_id),
        user_email=user_email,
        source=SOURCE_FRONTEND,
        level=LEVEL_ERROR,
        http_status=None,
        exc_type=component[:128] if component else None,
        message=message[:4000],
        stack_trace=stack[:_MAX_STACK_CHARS] if stack else None,
        method=None,
        path=path[:512] if path else None,
        # Ön yüz hatasında ekran = hatanın oluştuğu sayfa.
        screen_path=sanitize_screen_path(screen_path or path),
        request_body=mask_sensitive(extra) if extra else None,
        user_agent=user_agent[:512] if user_agent else None,
        fingerprint=build_fingerprint(SOURCE_FRONTEND, component, path, message[:120]),
    )
    await _persist(record)


def _send_to_sentry(exc: BaseException, context: dict[str, Any]) -> str | None:
    """Sentry yapılandırılmışsa olayı gönderir ve olay kimliğini döndürür.

    SENTRY_DSN boşsa `app.core.observability` Sentry'yi hiç kurmaz; burada da sessizce
    atlanır — dış servise bağımlılık isteğe bağlıdır.
    """
    try:
        from app.core import observability

        return observability.capture_exception(exc, context)
    except Exception:  # pragma: no cover — Sentry hiçbir koşulda isteği etkilemez
        logger.exception("Sentry'ye gönderilemedi")
        return None
