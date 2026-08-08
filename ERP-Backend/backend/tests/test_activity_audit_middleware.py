"""Aşama 1 — tenant aktivite denetimi middleware'i.

Sınananlar: hangi isteklerin kaydedildiği, gövde maskeleme/kırpma, aktör ve varlık
çıkarımı, ve en önemlisi **denetim yazımının isteği asla düşürmemesi**.

Veritabanı gerekmez: `AsyncSessionFactory` sahte bir oturumla değiştirilir.
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient

from app.middlewares import activity_audit
from app.middlewares.activity_audit import ActivityAuditMiddleware
from app.middlewares.request_context import RequestContextMiddleware
from app.models.activity_log import ACTOR_ANONYMOUS, ACTOR_USER, ActivityLog

TENANT_ID = uuid.uuid4()
USER_ID = uuid.uuid4()


class _FakeSession:
    def __init__(self, sink: list[ActivityLog]) -> None:
        self._sink = sink

    async def __aenter__(self) -> "_FakeSession":
        return self

    async def __aexit__(self, *_exc: object) -> bool:
        return False

    def add(self, obj: ActivityLog) -> None:
        self._sink.append(obj)

    async def commit(self) -> None:
        return None


@pytest.fixture
def kayitlar(monkeypatch: pytest.MonkeyPatch) -> list[ActivityLog]:
    sink: list[ActivityLog] = []
    monkeypatch.setattr(activity_audit, "AsyncSessionFactory", lambda: _FakeSession(sink))
    return sink


def _build_app() -> FastAPI:
    app = FastAPI()
    # Gerçek dizilimin aynısı: RequestContext dışta, ActivityAudit içte.
    app.add_middleware(ActivityAuditMiddleware)
    app.add_middleware(RequestContextMiddleware)

    @app.post("/api/v1/sales-orders")
    async def _create_order(request: Request, payload: dict[str, Any]) -> dict[str, bool]:
        # Gerçekte get_tenant_session / get_current_user'ın yazdığı alanlar.
        request.state.tenant_id = str(TENANT_ID)
        request.state.actor_user_id = str(USER_ID)
        request.state.actor_email = "ayse@musteri.com"
        request.state.actor_type = ACTOR_USER
        return {"ok": True}

    @app.patch("/api/v1/sales-orders/{order_id}")
    async def _patch_order(order_id: str, payload: dict[str, Any]) -> dict[str, str]:
        return {"id": order_id}

    @app.get("/api/v1/sales-orders")
    async def _list_orders() -> list[str]:
        return []

    @app.get("/api/v1/sales-orders/{order_id}")
    async def _get_order(order_id: str) -> JSONResponse:
        return JSONResponse(
            status_code=404,
            content={"success": False, "message": "Sipariş bulunamadı.", "error_code": "NOT_FOUND"},
        )

    @app.post("/api/v1/auth/login")
    async def _login(payload: dict[str, Any]) -> dict[str, bool]:
        return {"ok": True}

    @app.get("/api/v1/health")
    async def _health() -> dict[str, bool]:
        return {"ok": True}

    @app.post("/api/v1/patlat")
    async def _patlat(payload: dict[str, Any]) -> None:
        raise RuntimeError("beklenmeyen")

    return app


async def _client(app: FastAPI) -> AsyncClient:
    return AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    )


@pytest.mark.asyncio
async def test_yazma_istegi_kaydedilir_ve_govde_maskelenir(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        response = await client.post(
            "/api/v1/sales-orders",
            json={"partner": "OFU", "password": "gizli123", "nested": {"api_key": "abc"}},
            headers={"user-agent": "pytest"},
        )

    assert response.status_code == 200
    assert len(kayitlar) == 1
    kayit = kayitlar[0]
    assert kayit.method == "POST"
    assert kayit.path == "/api/v1/sales-orders"
    assert kayit.route_template == "/api/v1/sales-orders"
    assert kayit.status_code == 200
    assert kayit.request_id == response.headers["X-Request-Id"]
    assert kayit.tenant_id == TENANT_ID
    assert kayit.actor_user_id == USER_ID
    assert kayit.actor_email == "ayse@musteri.com"
    assert kayit.actor_type == ACTOR_USER
    assert kayit.user_agent == "pytest"
    assert kayit.duration_ms is not None
    # Maskeleme: iş verisi kalır, kimlik bilgisi gitmez.
    assert kayit.request_body["partner"] == "OFU"
    assert kayit.request_body["password"] == "***"
    assert kayit.request_body["nested"]["api_key"] == "***"


@pytest.mark.asyncio
async def test_basarili_get_kaydedilmez_ama_hatali_get_kaydedilir(
    kayitlar: list[ActivityLog],
) -> None:
    async with await _client(_build_app()) as client:
        await client.get("/api/v1/sales-orders")
        assert kayitlar == []

        await client.get("/api/v1/sales-orders/42")

    assert len(kayitlar) == 1
    kayit = kayitlar[0]
    assert kayit.status_code == 404
    assert kayit.error_code == "NOT_FOUND"
    assert kayit.error_message == "Sipariş bulunamadı."
    # Kimliği doğrulanmamış istek anonim olarak işaretlenir.
    assert kayit.actor_type == ACTOR_ANONYMOUS


@pytest.mark.asyncio
async def test_varlik_turu_ve_kimligi_rotadan_cikarilir(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        await client.patch("/api/v1/sales-orders/SO-2026-0001", json={"note": "güncelleme"})

    kayit = kayitlar[0]
    assert kayit.route_template == "/api/v1/sales-orders/{order_id}"
    assert kayit.entity_type == "sales-orders"
    assert kayit.entity_id == "SO-2026-0001"


@pytest.mark.asyncio
async def test_kullanicinin_bulundugu_ekran_kaydedilir(kayitlar: list[ActivityLog]) -> None:
    """Sunucu yalnız API yolunu bilir; ekran bilgisini tarayıcı başlıkla gönderir."""
    async with await _client(_build_app()) as client:
        await client.post(
            "/api/v1/sales-orders",
            json={"partner": "OFU"},
            headers={"X-Screen-Path": "/dashboard/sales/siparis"},
        )

    assert kayitlar[0].screen_path == "/dashboard/sales/siparis"


@pytest.mark.asyncio
async def test_uygulama_disi_ekran_yolu_reddedilir(kayitlar: list[ActivityLog]) -> None:
    """Başlık istemciden gelir: mutlak URL / protokol-göreli değerler kayda geçmemeli."""
    async with await _client(_build_app()) as client:
        await client.post(
            "/api/v1/sales-orders",
            json={"partner": "OFU"},
            headers={"X-Screen-Path": "https://kotu-site.example/calinti"},
        )
        await client.post(
            "/api/v1/sales-orders",
            json={"partner": "OFU"},
            headers={"X-Screen-Path": "//kotu-site.example"},
        )

    assert kayitlar[0].screen_path is None
    assert kayitlar[1].screen_path is None


@pytest.mark.asyncio
async def test_rota_sablonu_tam_yol_olarak_uretilir(kayitlar: list[ActivityLog]) -> None:
    """Canlı testte yakalandı: `scope["route"].path` iç router'a göreli geliyor
    (`/login`) ve `@router.post("")` uçlarında BOŞ kalıyordu. Şablon gerçek yoldan
    üretildiği için her iki durumda da tam ve doğru olmalı."""
    async with await _client(_build_app()) as client:
        await client.patch("/api/v1/sales-orders/SO-2026-0001", json={"note": "x"})
        await client.post("/api/v1/sales-orders", json={"partner": "OFU"})

    parametreli, parametresiz = kayitlar[0], kayitlar[1]
    assert parametreli.route_template == "/api/v1/sales-orders/{order_id}"
    # Parametresiz uçta da şablon boş kalmamalı.
    assert parametresiz.route_template == "/api/v1/sales-orders"
    assert parametresiz.entity_type == "sales-orders"


@pytest.mark.asyncio
async def test_login_kaydedilir_ama_govdesi_hic_saklanmaz(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        await client.post(
            "/api/v1/auth/login", json={"email": "ayse@musteri.com", "password": "gizli"},
        )

    assert len(kayitlar) == 1
    assert kayitlar[0].path == "/api/v1/auth/login"
    # Maskelemeye güvenmek yerine gövdeyi tamamen atarız.
    assert kayitlar[0].request_body is None


@pytest.mark.asyncio
async def test_saglik_yoklamasi_hic_kaydedilmez(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        await client.get("/api/v1/health")

    assert kayitlar == []


@pytest.mark.asyncio
async def test_buyuk_govde_kirpilir(kayitlar: list[ActivityLog], monkeypatch) -> None:
    monkeypatch.setattr(activity_audit._settings, "ACTIVITY_AUDIT_BODY_MAX_BYTES", 64)

    async with await _client(_build_app()) as client:
        await client.post("/api/v1/sales-orders", json={"note": "x" * 5000})

    assert kayitlar[0].request_body == {"_truncated": True, "_bytes": pytest.approx(5019, abs=50)}


@pytest.mark.asyncio
async def test_islenmemis_hata_500_olarak_kaydedilir(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        response = await client.post("/api/v1/patlat", json={"x": 1})

    assert response.status_code == 500
    assert len(kayitlar) == 1
    assert kayitlar[0].status_code == 500


@pytest.mark.asyncio
async def test_denetim_yazimi_patlarsa_istek_etkilenmez(monkeypatch: pytest.MonkeyPatch) -> None:
    """En kritik garanti: audit altyapısı çökse bile kullanıcı işlemi başarılı olmalı."""

    def _bozuk_factory() -> object:
        raise RuntimeError("veritabanı yok")

    monkeypatch.setattr(activity_audit, "AsyncSessionFactory", _bozuk_factory)

    async with await _client(_build_app()) as client:
        response = await client.post("/api/v1/sales-orders", json={"partner": "OFU"})

    assert response.status_code == 200
    assert response.json() == {"ok": True}


@pytest.mark.asyncio
async def test_kapatma_anahtari_denetimi_durdurur(
    kayitlar: list[ActivityLog], monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(activity_audit._settings, "ACTIVITY_AUDIT_ENABLED", False)

    async with await _client(_build_app()) as client:
        await client.post("/api/v1/sales-orders", json={"partner": "OFU"})

    assert kayitlar == []
