"""Doğrulama hatalarının yapısal olarak kaydedilmesi (destek portalı).

Destek personelinin asıl ihtiyacı: "kullanıcı ne göndermeye çalıştı, hangi alan hangi
kurala takıldı". Bu testler o bilginin kaybolmadan, okunabilir ve MASKELİ biçimde
`activity_log.error_detail`e düştüğünü korur.
"""

from __future__ import annotations

import uuid

import pytest
from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.core.validation_errors import (
    KIND_LOGIN,
    KIND_VALIDATION,
    normalize_validation_errors,
    summarize,
)
from app.middlewares import activity_audit
from app.middlewares.activity_audit import ActivityAuditMiddleware
from app.middlewares.request_context import (
    REQUEST_ID_HEADER,
    RequestContextMiddleware,
    request_id_of,
)
from app.models.activity_log import ActivityLog

USER_EMAIL = "ayse@musteri.com"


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


class _Line(BaseModel):
    quantity: int


class _Payload(BaseModel):
    notes: dict
    lines: list[_Line]
    password: str


async def _current_user(request: Request) -> str:
    """Gerçek get_current_user'ın yaptığı gibi aktörü request.state'e yazar."""
    request.state.actor_user_id = str(uuid.uuid4())
    request.state.actor_email = USER_EMAIL
    request.state.actor_type = "user"
    return "ok"


def _build_app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(ActivityAuditMiddleware)
    app.add_middleware(RequestContextMiddleware)

    # app.main'deki handler'ın birebir aynısı.
    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        request.state.validation_errors = normalize_validation_errors(exc.errors())
        return JSONResponse(
            status_code=422,
            content=jsonable_encoder(
                {
                    "success": False,
                    "detail": exc.errors(),
                    "error_code": "VALIDATION_ERROR",
                    "data": None,
                    "request_id": request_id_of(request),
                },
            ),
        )

    @app.put("/api/v1/orders")
    async def _orders(body: _Payload, _u: str = Depends(_current_user)) -> dict[str, bool]:
        return {"ok": True}

    @app.post("/api/v1/auth/login")
    async def _login(request: Request, body: dict) -> JSONResponse:
        request.state.attempted_email = body.get("email", "")
        return JSONResponse(
            status_code=401,
            content={"success": False, "message": "Geçersiz kimlik bilgileri."},
        )

    return app


async def _client(app: FastAPI) -> AsyncClient:
    return AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test",
    )


# ── Uçtan uca: 422 kaydı ────────────────────────────────────────────────────
@pytest.mark.asyncio
async def test_dogrulama_hatasi_yapisal_olarak_kaydedilir(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        response = await client.put(
            "/api/v1/orders",
            json={"notes": "metin-olmamali", "lines": [{"quantity": "abc"}]},
        )

    assert response.status_code == 422
    kayit = kayitlar[0]

    assert kayit.error_code == "VALIDATION_ERROR"
    assert kayit.error_detail["kind"] == KIND_VALIDATION

    hatalar = {e["field"]: e for e in kayit.error_detail["errors"]}
    # Hangi alan, hangi kural, kullanıcı ne gönderdi.
    assert hatalar["notes"]["rule"] == "dict_type"
    assert hatalar["notes"]["input"] == "metin-olmamali"
    assert hatalar["notes"]["message"] == "Nesne (sözlük) bekleniyordu"
    # İç içe alanlarda yol korunur.
    assert hatalar["lines[0].quantity"]["rule"] == "int_parsing"
    assert hatalar["lines[0].quantity"]["input"] == "abc"
    # Gönderilmeyen zorunlu alan da raporlanır.
    assert hatalar["password"]["rule"] == "missing"


@pytest.mark.asyncio
async def test_cok_satirli_istekte_de_dokum_kaydedilir(kayitlar: list[ActivityLog]) -> None:
    """Canlı testte yakalanan kusur: çok alanlı hatada 422 gövdesi boyut sınırını aşıp
    kesiliyor, ayrıştırılamıyor ve kayıt BOŞ kalıyordu — oysa desteğin en çok ihtiyaç
    duyduğu durum tam olarak bu. Döküm artık gövdeden değil handler'dan gelir."""
    async with await _client(_build_app()) as client:
        response = await client.put(
            "/api/v1/orders",
            json={
                "notes": {},
                "password": "x",
                # 40 satırın her biri iki ayrı hata üretir → yanıt gövdesi çok büyük.
                "lines": [{"quantity": "abc", "dolgu": "y" * 200} for _ in range(40)],
            },
        )

    assert response.status_code == 422
    kayit = kayitlar[0]
    assert kayit.error_detail is not None, "büyük yanıtta döküm kaybolmamalı"
    assert kayit.error_code == "VALIDATION_ERROR"
    assert len(kayit.error_detail["errors"]) > 0
    assert kayit.error_message


@pytest.mark.asyncio
async def test_dogrulama_hatasinda_kullanici_bilgisi_kaydedilir(
    kayitlar: list[ActivityLog],
) -> None:
    """422, bağımlılıklar çözüldükten SONRA oluşur → aktör bilinir ve kaydedilmelidir."""
    async with await _client(_build_app()) as client:
        await client.put("/api/v1/orders", json={"notes": "x", "lines": []})

    assert kayitlar[0].actor_email == USER_EMAIL
    assert kayitlar[0].actor_type == "user"
    assert kayitlar[0].actor_user_id is not None


def test_eksik_alan_icin_ust_nesne_kaydedilmez() -> None:
    """`missing` kuralında Pydantic `input` olarak TÜM üst nesneyi verir.

    Kaydetmek anlamsızdır (göndermediği alanın değeri yoktur) ve her eksik alan başına
    gövdeyi tekrarlayarak kaydı şişirir — canlı testte tespit edildi.
    """
    payload = normalize_validation_errors(
        [
            {
                "type": "missing",
                "loc": ["body", "unit_id"],
                "msg": "Field required",
                "input": {"quantity": "abc", "material_id": "x", "not": "relevant"},
            },
        ],
    )

    assert "input" not in payload["errors"][0]


def test_hatali_deger_veren_kurallarda_input_korunur() -> None:
    payload = normalize_validation_errors(
        [{"type": "int_parsing", "loc": ["body", "quantity"], "msg": "m", "input": "abc"}],
    )

    assert payload["errors"][0]["input"] == "abc"


def test_tarih_kurallari_turkcelestirilmis() -> None:
    """Canlı testte `date_from_datetime_parsing` İngilizce mesaja düşüyordu."""
    payload = normalize_validation_errors(
        [
            {
                "type": "date_from_datetime_parsing",
                "loc": ["body", "order_date"],
                "msg": "Input should be a valid date or datetime, invalid character in year",
                "input": "32-13-2026",
            },
        ],
    )

    assert payload["errors"][0]["message"] == "Geçerli bir tarih değil"
    assert payload["errors"][0]["input"] == "32-13-2026"


@pytest.mark.asyncio
async def test_hassas_alanin_hatali_degeri_kayda_gecmez(kayitlar: list[ActivityLog]) -> None:
    """Parola alanı doğrulamaya takılsa bile GÖNDERİLEN DEĞER yazılmamalı."""
    async with await _client(_build_app()) as client:
        await client.put(
            "/api/v1/orders",
            json={"notes": {}, "lines": [], "password": {"gecersiz": "tip"}},
        )

    hatalar = {e["field"]: e for e in kayitlar[0].error_detail["errors"]}
    assert hatalar["password"]["input"] == "***"


@pytest.mark.asyncio
async def test_422_yaniti_destek_kodu_tasir(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        response = await client.put("/api/v1/orders", json={})

    body = response.json()
    assert body["request_id"] == response.headers[REQUEST_ID_HEADER]
    assert body["error_code"] == "VALIDATION_ERROR"
    # Geri uyum: ön yüz `detail` dizisini okuyor, biçimi korunmalı.
    assert isinstance(body["detail"], list)
    assert "loc" in body["detail"][0] and "msg" in body["detail"][0]


@pytest.mark.asyncio
async def test_ozet_mesaj_liste_ekrani_icin_uretilir(kayitlar: list[ActivityLog]) -> None:
    async with await _client(_build_app()) as client:
        await client.put("/api/v1/orders", json={"notes": "x", "lines": []})

    assert "notes" in kayitlar[0].error_message
    assert "Nesne" in kayitlar[0].error_message


# ── Giriş denemeleri ────────────────────────────────────────────────────────
@pytest.mark.asyncio
async def test_basarisiz_giriste_denenen_eposta_kaydedilir(
    kayitlar: list[ActivityLog],
) -> None:
    """Gövde saklanmaz ama 'hangi e-posta denendi' destek için kritiktir."""
    async with await _client(_build_app()) as client:
        await client.post(
            "/api/v1/auth/login",
            json={"email": "unutan@musteri.com", "password": "yanlis-parola"},
        )

    kayit = kayitlar[0]
    assert kayit.error_detail == {
        "kind": KIND_LOGIN,
        "attempted_email": "unutan@musteri.com",
    }
    # Parola hiçbir alana sızmamalı.
    assert kayit.request_body is None
    assert "yanlis-parola" not in str(kayit.error_detail)


# ── Birim: normalize/summarize ──────────────────────────────────────────────
def test_bilinmeyen_kural_icin_ozgun_mesaj_kullanilir() -> None:
    payload = normalize_validation_errors(
        [{"type": "bilinmeyen_kural", "loc": ["body", "x"], "msg": "Custom message"}],
    )

    assert payload["errors"][0]["message"] == "Custom message"
    assert "raw_message" not in payload["errors"][0]


def test_turkce_karsilik_varken_ozgun_mesaj_da_saklanir() -> None:
    payload = normalize_validation_errors(
        [{"type": "missing", "loc": ["body", "x"], "msg": "Field required"}],
    )

    assert payload["errors"][0]["message"] == "Zorunlu alan gönderilmedi"
    assert payload["errors"][0]["raw_message"] == "Field required"


def test_query_ve_path_kaynaklari_ayirt_edilir() -> None:
    payload = normalize_validation_errors(
        [
            {"type": "int_parsing", "loc": ["query", "page"], "msg": "x"},
            {"type": "uuid_parsing", "loc": ["path", "order_id"], "msg": "y"},
        ],
    )

    assert payload["errors"][0]["location"] == "query"
    assert payload["errors"][1]["location"] == "path"


def test_cok_fazla_hata_kirpilir() -> None:
    payload = normalize_validation_errors(
        [{"type": "missing", "loc": ["body", f"f{i}"], "msg": "m"} for i in range(60)],
    )

    assert len(payload["errors"]) == 25
    assert payload["truncated"] == 35


def test_dogrulama_disi_govde_none_dondurur() -> None:
    assert normalize_validation_errors("bir metin") is None
    assert normalize_validation_errors([]) is None
    assert normalize_validation_errors(None) is None


def test_ozet_ilk_uc_alani_gosterir() -> None:
    payload = normalize_validation_errors(
        [{"type": "missing", "loc": ["body", f"f{i}"], "msg": "m"} for i in range(5)],
    )

    ozet = summarize(payload)
    assert ozet.count(":") == 3
    assert "+2 alan daha" in ozet
