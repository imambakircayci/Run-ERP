"""Aşama 0 — istek korelasyon kimliği (request-id) middleware'i.

Destek portalının tüm kayıtları bu kimlik üzerinden birbirine bağlanır; bu yüzden
üç garanti test edilir:
  1. Her yanıt `X-Request-Id` başlığı taşır ve kimlik istekten isteğe değişir.
  2. Exception handler'lar aynı kimliği yanıt gövdesine yazabilir.
  3. İŞLENMEMİŞ hatada bile kimlik `request.state` üzerinden okunabilir
     (ServerErrorMiddleware bu middleware'in dışında çalışır — hata kaydı Aşama 2'de
     buna dayanacak).

`app.main` içe aktarılmaz: gerçek ayar/veritabanı gerektirmesin diye middleware
kendi başına, minimal bir uygulamaya bağlanıp sınanır.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient

from app.middlewares.request_context import (
    REQUEST_ID_HEADER,
    RequestContextMiddleware,
    get_request_id,
    request_id_of,
)


class _Boom(Exception):
    """Handler'ı olan hata."""


def _build_app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(RequestContextMiddleware)

    @app.get("/ok")
    async def _ok() -> dict[str, str | None]:
        # Servis katmanı request nesnesi olmadan da kimliği görebilmeli.
        return {"ctx_request_id": get_request_id()}

    @app.get("/handled")
    async def _handled() -> None:
        raise _Boom()

    @app.exception_handler(_Boom)
    async def _boom_handler(request: Request, _exc: _Boom) -> JSONResponse:
        return JSONResponse(
            status_code=400,
            content={"success": False, "request_id": request_id_of(request)},
        )

    return app


async def _get(app: FastAPI, path: str, **kwargs: object):
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path, **kwargs)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_basarili_yanit_request_id_basligi_tasir() -> None:
    app = _build_app()

    response = await _get(app, "/ok")

    request_id = response.headers.get(REQUEST_ID_HEADER)
    assert response.status_code == 200
    assert request_id
    assert len(request_id) == 16
    # Middleware içindeki contextvar, endpoint'e de aynı değerle taşınmalı.
    assert response.json()["ctx_request_id"] == request_id


@pytest.mark.asyncio
async def test_her_istek_farkli_kimlik_alir() -> None:
    app = _build_app()

    first = await _get(app, "/ok")
    second = await _get(app, "/ok")

    assert first.headers[REQUEST_ID_HEADER] != second.headers[REQUEST_ID_HEADER]


@pytest.mark.asyncio
async def test_handler_ayni_kimligi_govdeye_yazabilir() -> None:
    app = _build_app()

    response = await _get(app, "/handled")

    assert response.status_code == 400
    assert response.json()["request_id"] == response.headers[REQUEST_ID_HEADER]


@pytest.mark.asyncio
async def test_islenmemis_hatada_kimlik_request_state_uzerinden_okunabilir() -> None:
    """Aşama 2'nin global 500 handler'ı bu davranışa dayanacak."""
    app = FastAPI()
    app.add_middleware(RequestContextMiddleware)
    seen: dict[str, str | None] = {}

    @app.get("/patlat")
    async def _patlat() -> None:
        raise RuntimeError("beklenmeyen")

    @app.exception_handler(Exception)
    async def _server_error(request: Request, _exc: Exception) -> JSONResponse:
        # Bu handler ServerErrorMiddleware'de, yani RequestContextMiddleware'in
        # DIŞINDA çalışır: contextvar sıfırlanmıştır ama scope["state"] yaşar.
        seen["ctx"] = get_request_id()
        seen["state"] = request_id_of(request)
        return JSONResponse(status_code=500, content={"request_id": request_id_of(request)})

    response = await _get(app, "/patlat")

    assert response.status_code == 500
    assert seen["ctx"] is None
    assert seen["state"]
    assert response.json()["request_id"] == seen["state"]
