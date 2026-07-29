"""İstek korelasyon bağlamı (request-id) — destek portalının omurgası.

Her HTTP isteğine kısa bir kimlik atanır:
  * `request.state.request_id` ile her katmandan okunabilir,
  * yanıt başlığında `X-Request-Id` olarak istemciye döner,
  * hata gövdelerine, aktivite ve hata kayıtlarına aynı kimlik yazılır.

Kullanıcı destek talebinde ekrandaki bu kodu verdiğinde, admin portalda tek aramayla
isteğin tamamına (gövde, hata, stack trace, o anki aktivite) ulaşılır.

Not: Saf ASGI middleware'dir. `BaseHTTPMiddleware` yerine bunun tercih edilme sebebi,
alt katmanda gövdeyi tüketmeden `send`/`receive` sarmalayabilmesidir (bkz. activity_audit).
"""

from __future__ import annotations

import uuid
from contextvars import ContextVar

from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

REQUEST_ID_HEADER = "X-Request-Id"

_request_id_ctx: ContextVar[str | None] = ContextVar("request_id", default=None)


def new_request_id() -> str:
    """Kullanıcının telefonda okuyabileceği kadar kısa, çakışması pratikte imkânsız kimlik."""
    return uuid.uuid4().hex[:16]


def get_request_id() -> str | None:
    """Bulunulan istek bağlamının kimliği (istek dışı çağrılarda None)."""
    return _request_id_ctx.get()


def request_id_of(request: Request | None) -> str | None:
    """Öncelik `request.state`; oradan okunamazsa contextvar'a düşülür.

    Handler'lar için ayrı bir yol gerekir: işlenmemiş hatalarda `ServerErrorMiddleware`
    bu middleware'in DIŞINDA çalışır (contextvar sıfırlanmış olur), ancak `scope["state"]`
    aynı sözlüğü paylaştığından `request.state.request_id` hâlâ okunabilir.
    """
    if request is not None:
        request_id = getattr(request.state, "request_id", None)
        if request_id:
            return str(request_id)
    return get_request_id()


class RequestContextMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = new_request_id()
        scope.setdefault("state", {})["request_id"] = request_id
        ctx_token = _request_id_ctx.set(request_id)

        async def send_with_request_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            _request_id_ctx.reset(ctx_token)
