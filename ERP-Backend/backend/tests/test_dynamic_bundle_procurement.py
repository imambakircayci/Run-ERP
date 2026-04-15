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

    data = PurchaseReceiptCreate(
        receipt_date=date.today(),
        currency_code="TRY",
        lines=[
            PurchaseReceiptLineCreate(
                material_id=mid,
                unit_of_measure_id=uid,
                quantity=Decimal("1"),
                unit_price=Decimal("10"),
            )
        ],
    )

    with pytest.raises(ERPException) as exc:
        await svc.create_draft(data)

    assert exc.value.status_code == 400
    assert "Dinamik paket" in (exc.value.detail or "")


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
