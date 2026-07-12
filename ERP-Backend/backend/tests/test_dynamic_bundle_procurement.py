"""Dinamik paket: mal kabul ve manuel stok kuralları (servis katmanı)."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ERPException
from app.schemas.procurement import PurchaseReceiptCreate, PurchaseReceiptLineCreate
from app.schemas.stock import StockMovementCreate
from app.services.purchase_receipt_service import PurchaseReceiptService
from app.services.stock_service import StockService


@pytest.mark.asyncio
async def test_mal_kabul_taslak_dinamik_paket_satir_reddedilir() -> None:
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()
    _mak_exec = MagicMock()
    _mak_exec.all = lambda: []
    session.execute = AsyncMock(return_value=_mak_exec)
    tenant_id = uuid.uuid4()
    svc = PurchaseReceiptService(session, tenant_id=tenant_id)

    mid = uuid.uuid4()
    uid = uuid.uuid4()

    dyn_mat = SimpleNamespace(
        id=mid,
        material_number="DYN-PKG-1",
        bundle_type="DYNAMIC",
    )

    async def get_mat(_: uuid.UUID):
        return dyn_mat

    svc._mat_repo.get_by_id = get_mat

    pid = uuid.uuid4()
    wid = uuid.uuid4()

    async def get_partner(_: uuid.UUID):
        return SimpleNamespace(is_supplier=True)

    async def get_wh(_: uuid.UUID):
        return SimpleNamespace(id=wid, is_active=True, branch_id=None)

    svc._partner_repo.get_by_id = get_partner  # type: ignore[method-assign]
    svc._wh_repo.get_by_id = get_wh  # type: ignore[method-assign]

    data = PurchaseReceiptCreate(
        partner_id=pid,
        warehouse_id=wid,
        receipt_date=date.today(),
        currency_code="TRY",
        lines=[
            PurchaseReceiptLineCreate(
                material_id=mid,
                unit_of_measure_id=uid,
                quantity=Decimal("1"),
                unit_price=Decimal("10"),
                warehouse_id=wid,
            )
        ],
    )

    with pytest.raises(ERPException) as exc:
        await svc.create_draft(data)

    assert exc.value.status_code == 400
    assert "Dinamik paket" in (exc.value.detail or "")


@pytest.mark.asyncio
async def test_create_and_post_calls_create_draft_then_post() -> None:
    """Tek adımlı mal kabul: önce taslak, ardından post (aynı transaction içinde servis sırası)."""
    session = MagicMock()
    tenant_id = uuid.uuid4()
    svc = PurchaseReceiptService(session, tenant_id=tenant_id)

    header_id = uuid.uuid4()
    calls: list[str] = []

    async def fake_create_draft(data: PurchaseReceiptCreate, user_id=None):
        calls.append("draft")
        return SimpleNamespace(id=header_id)

    async def fake_post(header_id_arg: uuid.UUID, user_id=None):
        calls.append("post")
        assert header_id_arg == header_id
        return SimpleNamespace(id=header_id_arg, status="posted")

    svc.create_draft = fake_create_draft  # type: ignore[method-assign]
    svc.post = fake_post  # type: ignore[method-assign]

    mid = uuid.uuid4()
    uid = uuid.uuid4()
    pid = uuid.uuid4()
    wid = uuid.uuid4()
    data = PurchaseReceiptCreate(
        partner_id=pid,
        warehouse_id=wid,
        receipt_date=date.today(),
        currency_code="TRY",
        lines=[
            PurchaseReceiptLineCreate(
                material_id=mid,
                unit_of_measure_id=uid,
                quantity=Decimal("1"),
                unit_price=Decimal("1"),
                warehouse_id=wid,
            )
        ],
    )

    out = await svc.create_and_post(data)
    assert calls == ["draft", "post"]
    assert getattr(out, "status") == "posted"


@pytest.mark.asyncio
async def test_manuel_stok_501_dinamik_paket_reddedilir() -> None:
    session = AsyncMock()
    tenant_id = uuid.uuid4()
    svc = StockService(session, tenant_id=tenant_id)

    mid = uuid.uuid4()
    uid = uuid.uuid4()

    svc._mat_repo.get_by_id = AsyncMock(
        return_value=SimpleNamespace(bundle_type="DYNAMIC", allow_negative_stock=False),
    )
    svc._multi_warehouse_enabled = AsyncMock(return_value=False)
    svc._get_default_warehouse_id = AsyncMock(return_value=uuid.uuid4())

    body = StockMovementCreate(
        movement_type="501",
        material_id=mid,
        quantity=Decimal("1"),
        unit_of_measure_id=uid,
        warehouse_id=None,
        reference_type=None,
        reference_id=None,
        bom_header_id=None,
        reversed_movement_id=None,
        note=None,
    )

    with pytest.raises(ERPException) as exc:
        await svc.post_movement(body)

    assert exc.value.status_code == 400
    assert "Dinamik paket" in (exc.value.detail or "")
