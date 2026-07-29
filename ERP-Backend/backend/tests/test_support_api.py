"""Aşama 3 — destek portalı okuma uçları.

Veritabanı gerektiren sorgular entegrasyon testlerine bırakıldı; burada yetki kapısı
(RBAC), girdi doğrulama ve zaman çizelgesi birleştirme mantığı sınanır.
"""

from __future__ import annotations

import uuid

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api import deps
from app.api.v1 import support as support_api
from app.core.auth import rbac, tokens
from app.core.exceptions import ERPException
from app.services import support_service
from app.services.support_service import (
    MAX_PER_PAGE,
    SupportService,
    _as_uuid_or_400,
    _clamp_page,
)


# ── RBAC: kim destek verilerini görebilir ────────────────────────────────────
def test_audit_view_izni_rollere_dogru_dagitilmis() -> None:
    assert rbac.has_permission(rbac.ROLE_SUPER_ADMIN, rbac.PERM_AUDIT_VIEW)
    assert rbac.has_permission(rbac.ROLE_SUPPORT_ADMIN, rbac.PERM_AUDIT_VIEW)
    # read_only rolü müşteri verisi/aktivitesi göremez.
    assert not rbac.has_permission(rbac.ROLE_READ_ONLY, rbac.PERM_AUDIT_VIEW)


def test_audit_view_salt_okuma_sayilir_ve_denetim_izine_yazilmaz() -> None:
    """Her liste görüntülemesi audit tablosuna satır atsaydı tablo gürültüye boğulurdu."""
    assert rbac.PERM_AUDIT_VIEW in rbac.READ_PERMISSIONS
    assert not rbac.auto_audit(rbac.PERM_AUDIT_VIEW)
    assert not rbac.requires_step_up(rbac.PERM_AUDIT_VIEW)


@pytest.fixture
def iptal_kontrolu_kapali(monkeypatch: pytest.MonkeyPatch) -> None:
    """Redis olmadan çalışmak için jti denylist sorgusu devre dışı."""

    async def _not_revoked(_jti: str | None) -> bool:
        return False

    monkeypatch.setattr(deps.admin_revocation, "is_revoked", _not_revoked)


def _app() -> FastAPI:
    app = FastAPI()
    app.include_router(support_api.router, prefix="/api/v1/admin")

    @app.exception_handler(ERPException)
    async def _erp_handler(_request, exc: ERPException):  # noqa: ANN001, ANN202
        from fastapi.responses import JSONResponse

        return JSONResponse(status_code=exc.status_code, content={"message": exc.detail})

    return app


async def _get(path: str, token: str | None) -> object:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    transport = ASGITransport(app=_app(), raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path, headers=headers)


@pytest.mark.asyncio
async def test_read_only_admin_destek_verisine_erisemez(iptal_kontrolu_kapali: None) -> None:
    token, _ = tokens.create_access_token(
        str(uuid.uuid4()), rbac.ROLE_READ_ONLY, "readonly@run-erp.com",
    )

    response = await _get("/api/v1/admin/support/tenants", token)

    assert response.status_code == 403


@pytest.mark.asyncio
async def test_kimliksiz_istek_reddedilir() -> None:
    response = await _get("/api/v1/admin/support/tenants", None)

    assert response.status_code in {401, 403}


# ── Girdi doğrulama ──────────────────────────────────────────────────────────
def test_gecersiz_uuid_400_dondurur() -> None:
    with pytest.raises(ERPException) as hata:
        _as_uuid_or_400("bu-bir-uuid-degil", "şirket kimliği")

    assert hata.value.status_code == 400
    assert "şirket kimliği" in hata.value.detail


def test_bos_deger_filtre_uygulanmaz() -> None:
    assert _as_uuid_or_400(None, "x") is None
    assert _as_uuid_or_400("", "x") is None


def test_sayfa_boyutu_sinirlanir() -> None:
    """Tek istekte tüm tabloyu çekmeye çalışan çağrılar sınırlanmalı."""
    assert _clamp_page(0, 10) == (1, 10)
    assert _clamp_page(3, 10_000) == (3, MAX_PER_PAGE)
    assert _clamp_page(-5, 0) == (1, 1)


# ── Zaman çizelgesi birleştirme ──────────────────────────────────────────────
@pytest.mark.asyncio
async def test_timeline_aktivite_ve_hatayi_zaman_sirasina_gore_birlestirir(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service = SupportService(session=None)  # type: ignore[arg-type]

    async def _fake_activity(**_kwargs: object) -> dict[str, object]:
        return {
            "items": [
                {"id": 1, "occurred_at": "2026-07-28T10:00:00+00:00", "path": "/a"},
                {"id": 2, "occurred_at": "2026-07-28T10:02:00+00:00", "path": "/b"},
            ],
        }

    async def _fake_errors(**_kwargs: object) -> dict[str, object]:
        return {"items": [{"id": 9, "occurred_at": "2026-07-28T10:01:00+00:00"}]}

    monkeypatch.setattr(service, "list_activity", _fake_activity)
    monkeypatch.setattr(service, "list_errors", _fake_errors)

    timeline = await service.timeline(tenant_id=None, limit=10)

    # En yeni en üstte; hata kaydı iki aktivitenin arasına doğru yere girmeli.
    assert [item["kind"] for item in timeline] == ["activity", "error", "activity"]
    assert [item["data"]["id"] for item in timeline] == [2, 9, 1]


@pytest.mark.asyncio
async def test_timeline_limiti_asmaz(monkeypatch: pytest.MonkeyPatch) -> None:
    service = SupportService(session=None)  # type: ignore[arg-type]

    async def _many(**_kwargs: object) -> dict[str, object]:
        return {
            "items": [
                {"id": i, "occurred_at": f"2026-07-28T10:{i:02d}:00+00:00"} for i in range(30)
            ],
        }

    monkeypatch.setattr(service, "list_activity", _many)
    monkeypatch.setattr(service, "list_errors", _many)

    timeline = await service.timeline(limit=10)

    assert len(timeline) == 10


def test_serialize_uuid_ve_tarihi_metne_cevirir() -> None:
    tid = uuid.uuid4()
    assert support_service._serialize(tid) == str(tid)
    assert support_service._serialize(None) is None
    assert support_service._serialize(42) == 42
