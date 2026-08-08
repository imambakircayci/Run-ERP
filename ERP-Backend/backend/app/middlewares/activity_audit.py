"""Tenant aktivite denetimi — her yazma isteğini `public.activity_log`'a yazar.

Modül modül audit çağrısı serpiştirmek yerine tek bir jenerik middleware kullanılır:
hiçbir uç atlanmaz, yeni eklenen uçlar otomatik kapsanır.

Kapsam
------
* `POST/PUT/PATCH/DELETE` → her zaman kaydedilir,
* diğer metotlar (ör. `GET`) → yalnız `status >= 400` ise kaydedilir,
* `_SKIP_PATHS` → hiç kaydedilmez (sağlık yoklaması, token yenileme, dokümantasyon).

Güvenlik/gizlilik
-----------------
* Gövde `app.core.masking` süzgecinden geçer (parola/token/IBAN → `***`),
* `_BODYLESS_PATHS` üzerindeki uçların gövdesi hiç saklanmaz (login vb.),
* JSON olmayan gövdeler (dosya yükleme) saklanmaz, yalnız boyutu not edilir.

Dayanıklılık
------------
Kayıt, yanıt istemciye gönderildikten SONRA ayrı bir veritabanı oturumunda yazılır;
isteğin transaction'ına karışmaz. Yazma başarısız olursa istek etkilenmez — denetim
kaydı kaybı, kullanıcının işleminin başarısız olmasından iyidir.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 1.
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from typing import Any

from sqlalchemy import update
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import get_settings
from app.core.masking import body_snapshot
from app.core.screen_catalog import sanitize_screen_path
from app.core.validation_errors import KIND_LOGIN, normalize_validation_errors, summarize
from app.db.session import AsyncSessionFactory
from app.models.activity_log import ACTOR_ANONYMOUS, ACTOR_USER, ActivityLog
from app.models.support_session import SupportSession

logger = logging.getLogger(__name__)
_settings = get_settings()

_AUDITED_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

#: Hiç kaydedilmeyen yollar — gürültü (sağlık/yenileme) veya döngü riski (client-errors).
_SKIP_PATHS: tuple[str, ...] = (
    "/api/v1/health",
    "/api/v1/auth/refresh",
    "/api/v1/admin/auth/refresh",
    "/api/v1/client-errors",
    "/docs",
    "/redoc",
    "/openapi.json",
)

#: Kaydedilir ama GÖVDESİ asla saklanmaz — maskeleme listesine güvenmek yerine
#: kimlik bilgisi taşıyan uçlarda gövdeyi tamamen atarız.
_BODYLESS_PATHS: tuple[str, ...] = (
    "/api/v1/auth/login",
    "/api/v1/admin/auth/",
    "/api/v1/users/me/change-password",
    "/api/v1/auth/password-reset",
)

#: Hata yanıtından `error_code`/`message` okumak için tutulan azami gövde.
#: Kesilen gövde ayrıştırılamaz ve hata bağlamı tamamen kaybolur; bu yüzden iş kuralı
#: hatalarının sığacağı kadar geniş tutulur. (Doğrulama hataları bu yola hiç bağlı
#: değildir — handler yapısal dökümü doğrudan state'e bırakır.)
_MAX_ERROR_BODY_BYTES = 16_384


def _client_ip(headers: Headers, scope: Scope) -> str | None:
    """Denetim için güvenilir istemci IP'si.

    nginx `X-Real-IP`'yi `$remote_addr` ile ezer → istemci sahteleyemez.
    `X-Forwarded-For` istemci tarafından öne değer eklenerek sahtelenebildiğinden
    kullanılmaz (bkz. güvenlik bulgusu O3).
    """
    real_ip = headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()[:64] or None
    client = scope.get("client")
    return client[0] if client else None


#: Tarayıcının "kullanıcı şu an hangi ekranda" bilgisini taşıdığı başlık.
SCREEN_PATH_HEADER = "x-screen-path"


def _screen_path(headers: Headers) -> str | None:
    """Kullanıcının bulunduğu ekran yolu (query parametreleriyle birlikte).

    Doğrulama ve maskeleme `app.core.screen_catalog.sanitize_screen_path` içinde.
    """
    return sanitize_screen_path(headers.get(SCREEN_PATH_HEADER))


def _as_uuid(value: Any) -> uuid.UUID | None:
    if isinstance(value, uuid.UUID):
        return value
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return None


def _route_template(path: str, scope: Scope) -> str | None:
    """İstek yolundan parametreleri adlarıyla değiştirerek rota şablonu üretir.

    `scope["route"].path` KULLANILMAZ: bu sürümde iç router'a göreli geliyor
    (`/login`, `/enroll/confirm`) ve `@router.post("")` biçimindeki uçlarda boş kalıyor —
    canlı testte tespit edildi. Gerçek yol + `path_params` her zaman doğru sonucu verir:

        /api/v1/sales/orders/42 + {"order_id": "42"} → /api/v1/sales/orders/{order_id}
    """
    params = scope.get("path_params") or {}
    template = path
    # Uzun değerleri önce değiştir: kısa bir değer uzun bir değerin içinde geçebilir.
    for key, value in sorted(params.items(), key=lambda kv: len(str(kv[1])), reverse=True):
        if value is None:
            continue
        template = template.replace(str(value), "{" + key + "}")
    return template[:512] or None


def _entity_from_path(template: str | None, scope: Scope) -> tuple[str | None, str | None]:
    """Şablondan varlık türü, path parametresinden varlık kimliği çıkarır.

    Örn. `/api/v1/sales/orders/{order_id}` + `{"order_id": "42"}` → ("sales/orders", "42").
    """
    entity_type: str | None = None
    if template:
        segments = [s for s in template.split("/") if s and not s.startswith("{")]
        meaningful = [s for s in segments if s not in {"api", "v1"}]
        if meaningful:
            # İlk iki anlamlı segment ("sales/orders") modülü de kapsar.
            entity_type = "/".join(meaningful[:2])[:64]

    entity_id: str | None = None
    params = scope.get("path_params") or {}
    for key, value in params.items():
        if key.endswith("id") and value is not None:
            entity_id = str(value)[:128]
            break
    if entity_id is None and params:
        entity_id = str(next(iter(params.values())))[:128]

    return entity_type, entity_id


class ActivityAuditMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not _settings.ACTIVITY_AUDIT_ENABLED:
            await self.app(scope, receive, send)
            return

        path: str = scope.get("path", "")
        method: str = scope.get("method", "")
        if method == "OPTIONS" or any(path.startswith(p) for p in _SKIP_PATHS):
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        capture_body = (
            method in _AUDITED_METHODS
            and not any(path.startswith(p) for p in _BODYLESS_PATHS)
            and "application/json" in (headers.get("content-type") or "")
        )

        body_chunks = bytearray()
        body_total = 0
        body_cap = _settings.ACTIVITY_AUDIT_BODY_MAX_BYTES

        # Hata kaydı (Aşama 2) gövdeyi kendisi okuyamaz — istek gövdesi endpoint tarafından
        # tüketilmiş olur. Bu yüzden yakaladığımız ham gövdeyi canlı referansla state'e
        # bırakırız; exception handler oradan okuyup aynı maskeli gösterimi üretir.
        capture_meta: dict[str, Any] = {"total": 0}
        state_dict: dict[str, Any] = scope.setdefault("state", {})
        state_dict["_captured_body"] = body_chunks
        state_dict["_captured_body_meta"] = capture_meta

        async def receive_recording() -> Message:
            nonlocal body_total
            message = await receive()
            if capture_body and message["type"] == "http.request":
                chunk = message.get("body", b"")
                body_total += len(chunk)
                capture_meta["total"] = body_total
                if len(body_chunks) < body_cap:
                    body_chunks.extend(chunk[: body_cap - len(body_chunks)])
            return message

        status_code = 500
        error_chunks = bytearray()
        collect_error_body = False

        async def send_recording(message: Message) -> None:
            nonlocal status_code, collect_error_body
            if message["type"] == "http.response.start":
                status_code = message["status"]
                response_headers = Headers(raw=message.get("headers", []))
                collect_error_body = status_code >= 400 and "application/json" in (
                    response_headers.get("content-type") or ""
                )
            elif message["type"] == "http.response.body" and collect_error_body:
                if len(error_chunks) < _MAX_ERROR_BODY_BYTES:
                    chunk = message.get("body", b"")
                    error_chunks.extend(chunk[: _MAX_ERROR_BODY_BYTES - len(error_chunks)])
            await send(message)

        started = time.perf_counter()
        try:
            await self.app(scope, receive_recording, send_recording)
        except Exception:
            # İşlenmemiş hata: kaydı 500 olarak düş, sonra hatayı yukarı bırak
            # (ServerErrorMiddleware yanıtı üretecek).
            status_code = 500
            await self._persist(
                scope=scope,
                headers=headers,
                method=method,
                path=path,
                status_code=status_code,
                duration_ms=int((time.perf_counter() - started) * 1000),
                body_bytes=bytes(body_chunks),
                body_total=body_total,
                capture_body=capture_body,
                error_body=b"",
            )
            raise

        if method not in _AUDITED_METHODS and status_code < 400:
            return

        await self._persist(
            scope=scope,
            headers=headers,
            method=method,
            path=path,
            status_code=status_code,
            duration_ms=int((time.perf_counter() - started) * 1000),
            body_bytes=bytes(body_chunks),
            body_total=body_total,
            capture_body=capture_body,
            error_body=bytes(error_chunks),
        )

    async def _persist(
        self,
        *,
        scope: Scope,
        headers: Headers,
        method: str,
        path: str,
        status_code: int,
        duration_ms: int,
        body_bytes: bytes,
        body_total: int,
        capture_body: bool,
        error_body: bytes,
    ) -> None:
        try:
            state: dict[str, Any] = scope.get("state") or {}
            route_template = _route_template(path, scope)
            entity_type, entity_id = _entity_from_path(route_template, scope)
            error_code, error_message, error_detail = _parse_error_body(error_body)

            # Doğrulama hataları handler tarafından state'e bırakılır; yanıt gövdesinden
            # okumaya GÜVENİLMEZ (çok alanlı hatalarda gövde boyut sınırını aşıp kesilir).
            handler_errors = state.get("validation_errors")
            if handler_errors:
                error_detail = handler_errors
                error_code = error_code or "VALIDATION_ERROR"
                error_message = error_message or summarize(handler_errors)

            error_detail = _merge_login_context(error_detail, state)

            record = ActivityLog(
                request_id=state.get("request_id"),
                tenant_id=_as_uuid(state.get("tenant_id")),
                actor_user_id=_as_uuid(state.get("actor_user_id")),
                actor_email=state.get("actor_email"),
                actor_type=state.get("actor_type")
                or (ACTOR_USER if state.get("actor_user_id") else ACTOR_ANONYMOUS),
                impersonator_id=_as_uuid(state.get("impersonator_id")),
                impersonator_email=state.get("impersonator_email"),
                support_session_id=_as_uuid(state.get("support_session_id")),
                method=method,
                path=path[:512],
                screen_path=_screen_path(headers),
                route_template=route_template,
                status_code=status_code,
                duration_ms=duration_ms,
                ip=_client_ip(headers, scope),
                user_agent=(headers.get("user-agent") or None),
                entity_type=entity_type,
                entity_id=entity_id,
                request_body=_build_body_snapshot(
                    body_bytes, body_total, capture_body, headers,
                ),
                error_code=error_code,
                error_message=error_message,
                error_detail=error_detail,
            )

            async with AsyncSessionFactory() as session:
                session.add(record)
                # Destek oturumunda BAŞARILI bir yazma yapıldıysa sayacı artır —
                # "bu oturumda müşteri verisinde kaç değişiklik yapıldı" şeffaflık için.
                if (
                    record.support_session_id is not None
                    and method in _AUDITED_METHODS
                    and status_code < 400
                ):
                    await session.execute(
                        update(SupportSession)
                        .where(SupportSession.id == record.support_session_id)
                        .values(write_count=SupportSession.write_count + 1),
                    )
                await session.commit()
        except Exception:  # pragma: no cover — denetim yazımı isteği asla düşürmemeli
            logger.exception("activity_log yazılamadı: %s %s", method, path)


def _merge_login_context(
    error_detail: dict[str, Any] | None,
    state: dict[str, Any],
) -> dict[str, Any] | None:
    """Giriş denemelerinde DENENEN e-postayı kayda ekler.

    Giriş uçlarının gövdesi hiç saklanmaz (parola taşır), ama "kullanıcı giriş yapamıyor"
    destek vakasında hangi e-postanın denendiği kritik bilgidir. Uç, e-postayı
    `request.state.attempted_email` ile bırakır; parola hiçbir koşulda yazılmaz.
    """
    attempted = state.get("attempted_email")
    if not attempted:
        return error_detail

    payload = dict(error_detail) if error_detail else {"kind": KIND_LOGIN}
    payload["attempted_email"] = str(attempted)[:255]
    return payload


def _build_body_snapshot(
    body_bytes: bytes,
    body_total: int,
    capture_body: bool,
    headers: Headers,
) -> dict[str, Any] | None:
    """Gövdeyi maskeli ve sınırlı biçimde JSONB'ye uygun hale getirir."""
    if not capture_body:
        content_type = headers.get("content-type") or ""
        if content_type and not content_type.startswith("application/json"):
            # Dosya yükleme vb.: içerik saklanmaz, izi kalsın diye türü/boyutu not edilir.
            return {"_content_type": content_type[:100], "_bytes": body_total}
        return None

    return body_snapshot(body_bytes, body_total)


def _parse_error_body(
    error_body: bytes,
) -> tuple[str | None, str | None, dict[str, Any] | None]:
    """Hata yanıtından (error_code, okunabilir mesaj, yapısal döküm) çıkarır.

    Doğrulama hatalarında (422) `detail` ham bir listedir; düz metin olarak saklanırsa
    destek personeli "hangi alan, hangi kural" sorusunu cevaplayamaz. Bu yüzden liste
    ayrıca `error_detail` sütununa yapısal olarak yazılır ve mesaj alanına da okunabilir
    bir özet konur.
    """
    if not error_body:
        return None, None, None
    try:
        parsed = json.loads(error_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None, None, None
    if not isinstance(parsed, dict):
        return None, None, None

    error_code = parsed.get("error_code")
    detail = parsed.get("detail")
    message = parsed.get("message")

    error_detail = normalize_validation_errors(detail)
    if error_detail is not None:
        # Doğrulama hatası: özet mesaj + yapısal döküm.
        summary = summarize(error_detail)
        return (
            str(error_code)[:64] if error_code else "VALIDATION_ERROR",
            (message or summary or "")[:2000] or None,
            error_detail,
        )

    if message is None:
        message = detail
    if isinstance(message, (list, dict)):
        message = json.dumps(message, ensure_ascii=False)

    return (
        str(error_code)[:64] if error_code else None,
        str(message)[:2000] if message else None,
        None,
    )
