"""Aşama 2 — hata kaydı (error_log).

Sınananlar: işlenmemiş bir hatanın kayda dönüşmesi, parmak izi gruplaması, istek
gövdesinin maskeli olarak kaydedilmesi ve kaydın isteği asla düşürmemesi.
"""

from __future__ import annotations

import uuid

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient

from app.middlewares.activity_audit import ActivityAuditMiddleware
from app.middlewares.request_context import (
    REQUEST_ID_HEADER,
    RequestContextMiddleware,
    request_id_of,
)
from app.models.error_log import SOURCE_BACKEND, ErrorLog
from app.services import error_log_service
from app.services.error_log_service import build_fingerprint, record_server_error

TENANT_ID = uuid.uuid4()
USER_ID = uuid.uuid4()


class _FakeSession:
    def __init__(self, sink: list[ErrorLog]) -> None:
        self._sink = sink

    async def __aenter__(self) -> "_FakeSession":
        return self

    async def __aexit__(self, *_exc: object) -> bool:
        return False

    def add(self, obj: ErrorLog) -> None:
        self._sink.append(obj)

    async def commit(self) -> None:
        return None


@pytest.fixture
def hatalar(monkeypatch: pytest.MonkeyPatch) -> list[ErrorLog]:
    sink: list[ErrorLog] = []
    monkeypatch.setattr(error_log_service, "AsyncSessionFactory", lambda: _FakeSession(sink))
    return sink


@pytest.fixture
def denetim_bosa_yazar(monkeypatch: pytest.MonkeyPatch) -> None:
    """activity_log yazımı sahte oturuma yönlendirilir.

    Denetim middleware'i KAPATILMAZ: istek gövdesini yakalayan odur, hata kaydı da o
    kopyayı kullanır (gövde endpoint tarafından tüketilmiş olduğundan tekrar okunamaz).
    """
    from app.middlewares import activity_audit

    monkeypatch.setattr(activity_audit, "AsyncSessionFactory", lambda: _FakeSession([]))


def _build_app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(ActivityAuditMiddleware)
    app.add_middleware(RequestContextMiddleware)

    @app.post("/api/v1/sales-orders")
    async def _create(request: Request, payload: dict) -> None:
        request.state.tenant_id = str(TENANT_ID)
        request.state.actor_user_id = str(USER_ID)
        request.state.actor_email = "ayse@musteri.com"
        raise ValueError("beklenmeyen hesaplama hatası")

    @app.exception_handler(Exception)
    async def _handler(request: Request, exc: Exception) -> JSONResponse:
        # app.main._server_error_response'un birebir aynısı: bu handler
        # RequestContextMiddleware'in dışında çalıştığından başlığı KENDİSİ eklemeli.
        await record_server_error(request, exc, http_status=500)
        request_id = request_id_of(request)
        return JSONResponse(
            status_code=500,
            content={"success": False, "request_id": request_id},
            headers={REQUEST_ID_HEADER: request_id} if request_id else None,
        )

    return app


async def _client(app: FastAPI) -> AsyncClient:
    return AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test",
    )


@pytest.mark.asyncio
async def test_islenmemis_hata_stack_trace_ile_kaydedilir(
    hatalar: list[ErrorLog], denetim_bosa_yazar: None,
) -> None:
    async with await _client(_build_app()) as client:
        response = await client.post(
            "/api/v1/sales-orders",
            json={"partner": "OFU", "password": "gizli"},
            headers={"user-agent": "pytest"},
        )

    assert response.status_code == 500
    assert len(hatalar) == 1
    kayit = hatalar[0]
    assert kayit.source == SOURCE_BACKEND
    assert kayit.exc_type == "ValueError"
    assert kayit.message == "beklenmeyen hesaplama hatası"
    assert "ValueError" in kayit.stack_trace
    assert kayit.http_status == 500
    assert kayit.method == "POST"
    assert kayit.path == "/api/v1/sales-orders"
    assert kayit.tenant_id == TENANT_ID
    assert kayit.user_id == USER_ID
    assert kayit.user_email == "ayse@musteri.com"
    # Kullanıcıya gösterilen destek kodu ile kayıt aynı kimliği taşımalı.
    assert kayit.request_id == response.json()["request_id"]
    assert kayit.request_id == response.headers["X-Request-Id"]


@pytest.mark.asyncio
async def test_istek_govdesi_maskeli_kaydedilir(
    hatalar: list[ErrorLog], denetim_bosa_yazar: None,
) -> None:
    """Hata anında gövde endpoint tarafından tüketilmiş olur; denetim middleware'inin
    yakaladığı kopyadan okunur."""
    async with await _client(_build_app()) as client:
        await client.post("/api/v1/sales-orders", json={"partner": "OFU", "password": "gizli"})

    kayit = hatalar[0]
    assert kayit.request_body == {"partner": "OFU", "password": "***"}


@pytest.mark.asyncio
async def test_ayni_hata_ayni_parmak_izini_alir(
    hatalar: list[ErrorLog], denetim_bosa_yazar: None,
) -> None:
    async with await _client(_build_app()) as client:
        await client.post("/api/v1/sales-orders", json={"a": 1})
        await client.post("/api/v1/sales-orders", json={"b": 2})

    assert hatalar[0].fingerprint == hatalar[1].fingerprint
    assert hatalar[0].fingerprint


def test_parmak_izi_farkli_hatalari_ayirir() -> None:
    a = build_fingerprint("backend", "ValueError", "/api/v1/x", "app/services/x.py:f")
    b = build_fingerprint("backend", "KeyError", "/api/v1/x", "app/services/x.py:f")
    assert a != b
    assert a == build_fingerprint("backend", "ValueError", "/api/v1/x", "app/services/x.py:f")


@pytest.mark.asyncio
async def test_kayit_yazimi_patlarsa_yanit_yine_doner(
    monkeypatch: pytest.MonkeyPatch, denetim_bosa_yazar: None,
) -> None:
    def _bozuk() -> object:
        raise RuntimeError("veritabanı yok")

    monkeypatch.setattr(error_log_service, "AsyncSessionFactory", _bozuk)

    async with await _client(_build_app()) as client:
        response = await client.post("/api/v1/sales-orders", json={"a": 1})

    assert response.status_code == 500
    assert response.json()["request_id"]
