"""PATCH teslimat satırları — doğrulama ve rollback/apply sırası."""

from __future__ import annotations

import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ERPException
from app.schemas.sales import SalesDeliveryLineInput, SalesDeliveryPatch
from app.services.sales_delivery_service import SalesDeliveryService


@pytest.mark.asyncio
async def test_aggregate_delivery_patch_quantities_sums_dup_lines() -> None:
    lid = uuid.uuid4()
    m = SalesDeliveryService._aggregate_delivery_patch_quantities(
        [
            SalesDeliveryLineInput(sales_order_line_id=lid, quantity=Decimal("2")),
            SalesDeliveryLineInput(sales_order_line_id=lid, quantity=Decimal("3")),
        ],
    )
    assert m[lid] == Decimal("5")


@pytest.mark.asyncio
async def test_validate_new_delivery_totals_allows_old_plus_open() -> None:
    svc = SalesDeliveryService(MagicMock(), tenant_id=uuid.uuid4())
    lid = uuid.uuid4()
    ol = SimpleNamespace(
        id=lid,
        line_kind="NORMAL",
        quantity=Decimal("10"),
        delivered_quantity=Decimal("7"),
        invoiced_quantity=Decimal("0"),
    )
    lm = {lid: ol}
    order = SimpleNamespace(lines=[ol], order_kind="NORMAL")
    svc._validate_new_delivery_totals_against_order(
        order=order,
        line_map=lm,
        new_by_sol={lid: Decimal("5")},
        old_by_sol={lid: Decimal("3")},
        is_return_order=False,
    )


@pytest.mark.asyncio
async def test_validate_new_delivery_totals_rejects_over_cap() -> None:
    svc = SalesDeliveryService(MagicMock(), tenant_id=uuid.uuid4())
    lid = uuid.uuid4()
    ol = SimpleNamespace(
        id=lid,
        line_kind="NORMAL",
        quantity=Decimal("10"),
        delivered_quantity=Decimal("7"),
        invoiced_quantity=Decimal("0"),
    )
    lm = {lid: ol}
    order = SimpleNamespace(lines=[ol], order_kind="NORMAL")
    with pytest.raises(ERPException) as ei:
        svc._validate_new_delivery_totals_against_order(
            order=order,
            line_map=lm,
            new_by_sol={lid: Decimal("7")},
            old_by_sol={lid: Decimal("3")},
            is_return_order=False,
        )
    assert ei.value.status_code == 400


@pytest.mark.asyncio
async def test_patch_delivery_lines_triggers_rollback_then_apply(monkeypatch: pytest.MonkeyPatch) -> None:
    session = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    tenant_id = uuid.uuid4()
    did = uuid.uuid4()
    oid = uuid.uuid4()
    lid = uuid.uuid4()

    dl_row = SimpleNamespace(
        id=uuid.uuid4(),
        sales_order_line_id=lid,
        quantity=Decimal("3"),
        created_at=__import__("datetime").datetime.now(__import__("datetime").timezone.utc),
    )
    ol = SimpleNamespace(
        id=lid,
        line_no=1,
        line_kind="NORMAL",
        parent_line_id=None,
        material_id=uuid.uuid4(),
        unit_of_measure_id=uuid.uuid4(),
        quantity=Decimal("10"),
        delivered_quantity=Decimal("5"),
        invoiced_quantity=Decimal("0"),
        unit_price=None,
    )
    order = SimpleNamespace(id=oid, lines=[ol], order_kind="NORMAL", partner_id=uuid.uuid4(), currency_code="TRY")
    header = SimpleNamespace(
        id=did,
        sales_order_id=oid,
        status="POSTED",
        lines=[dl_row],
        sales_order=order,
        delivery_date=__import__("datetime").date.today(),
        document_no="3000000001",
        warehouse_id=uuid.uuid4(),
    )

    class _Res:
        def scalar_one_or_none(self) -> object:
            return header

    session.execute = AsyncMock(return_value=_Res())

    svc = SalesDeliveryService(session, tenant_id=tenant_id)

    svc._delivery_linked_invoice_ids = AsyncMock(return_value=set())  # type: ignore[method-assign]
    rb = AsyncMock()
    ap = AsyncMock()
    monkeypatch.setattr(svc, "_rollback_posted_delivery_lines_for_rewrite", rb)
    monkeypatch.setattr(svc, "_apply_delivery_line_inputs", ap)

    body = SalesDeliveryPatch(
        lines=[SalesDeliveryLineInput(sales_order_line_id=lid, quantity=Decimal("4"))],
    )
    await svc.patch_delivery(did, body, user_id=None)

    rb.assert_awaited_once()
    ap.assert_awaited_once()
    call_kw = ap.await_args.kwargs
    assert call_kw["line_inputs"][0].quantity == Decimal("4")
