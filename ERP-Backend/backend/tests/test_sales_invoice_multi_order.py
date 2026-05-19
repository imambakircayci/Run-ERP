"""Çoklu sipariş → tek satış faturası: create_and_post doğrulamaları."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ERPException
from app.models.sales.sales_invoice_order_link import SalesInvoiceOrderLink
from app.schemas.sales import SalesInvoiceCreate, SalesInvoiceLineInput
from app.services.sales_invoice_service import SalesInvoiceService


def _make_line() -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid.uuid4(),
        line_no=1,
        created_at=datetime.now(timezone.utc),
        line_kind="NORMAL",
        parent_line_id=None,
        material_id=uuid.uuid4(),
        unit_of_measure_id=uuid.uuid4(),
        quantity=Decimal("5"),
        delivered_quantity=Decimal("0"),
        invoiced_quantity=Decimal("0"),
        unit_price=Decimal("100"),
        line_discount_percent=None,
        line_discount_amount=None,
        vat_rate=Decimal("20"),
        otv_rate=Decimal("0"),
        material_number_snapshot="M-1",
        material_name_snapshot="Malzeme",
        material_type_snapshot="HM",
        description_snapshot=None,
    )


def _make_order(
    *,
    partner_id: uuid.UUID,
    warehouse_id: uuid.UUID,
    policy: str = "NOT_USED",
) -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid.uuid4(),
        partner_id=partner_id,
        status="CONFIRMED",
        currency_code="TRY",
        exchange_rate=None,
        exchange_rate_date=None,
        due_date=date(2026, 6, 1),
        delivery_note_policy=policy,
        order_kind="NORMAL",
        warehouse_id=warehouse_id,
        document_no="SO-1",
        lines=[_make_line()],
    )


def _build_service(orders: list[SimpleNamespace], monkeypatch: pytest.MonkeyPatch) -> SalesInvoiceService:
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    by_id = {o.id: o for o in orders}
    svc._load_order = AsyncMock(side_effect=lambda oid: by_id.get(oid))  # type: ignore[method-assign]
    svc._next_auto_document_no = AsyncMock(return_value="4000000001")  # type: ignore[method-assign]
    svc._mat_repo.get_by_id = AsyncMock(  # type: ignore[method-assign]
        return_value=SimpleNamespace(stock_management_enabled=True, bundle_type=None),
    )
    svc._stock.get_default_warehouse_id = AsyncMock(return_value=uuid.uuid4())  # type: ignore[method-assign]
    svc._stock.post_sales_delivery_601 = AsyncMock()  # type: ignore[method-assign]
    svc._auto_post_partner_debit_voucher = AsyncMock()  # type: ignore[method-assign]

    async def _noop(*_a: object, **_k: object) -> None:
        return None

    monkeypatch.setattr("app.services.sales_invoice_service._consume_reservation_for_line", _noop)
    monkeypatch.setattr("app.services.sales_invoice_service.record_sales_order_line_price_event", _noop)
    return svc


@pytest.mark.asyncio
async def test_multi_order_invoice_updates_every_order(monkeypatch: pytest.MonkeyPatch) -> None:
    """İki irsaliyesiz sipariş tek faturada birleşir; her siparişin satırı faturalanır."""
    partner = uuid.uuid4()
    wh = uuid.uuid4()
    o1 = _make_order(partner_id=partner, warehouse_id=wh)
    o2 = _make_order(partner_id=partner, warehouse_id=wh)
    svc = _build_service([o1, o2], monkeypatch)

    payload = SalesInvoiceCreate(
        sales_order_id=o1.id,
        sales_order_ids=[o1.id, o2.id],
        invoice_date=date(2026, 5, 19),
        lines=[
            SalesInvoiceLineInput(sales_order_line_id=o1.lines[0].id, quantity=Decimal("2")),
            SalesInvoiceLineInput(sales_order_line_id=o2.lines[0].id, quantity=Decimal("3")),
        ],
    )
    out = await svc.create_and_post(payload, user_id=None)

    assert out.status == "POSTED"
    assert o1.lines[0].invoiced_quantity == Decimal("2")
    assert o2.lines[0].invoiced_quantity == Decimal("3")
    order_links = [
        c.args[0]
        for c in svc._session.add.call_args_list
        if isinstance(c.args[0], SalesInvoiceOrderLink)
    ]
    assert len(order_links) == 2
    svc._auto_post_partner_debit_voucher.assert_awaited_once()


@pytest.mark.asyncio
async def test_multi_order_invoice_rejects_different_partner(monkeypatch: pytest.MonkeyPatch) -> None:
    wh = uuid.uuid4()
    o1 = _make_order(partner_id=uuid.uuid4(), warehouse_id=wh)
    o2 = _make_order(partner_id=uuid.uuid4(), warehouse_id=wh)
    svc = _build_service([o1, o2], monkeypatch)

    payload = SalesInvoiceCreate(
        sales_order_id=o1.id,
        sales_order_ids=[o1.id, o2.id],
        invoice_date=date(2026, 5, 19),
        lines=[SalesInvoiceLineInput(sales_order_line_id=o1.lines[0].id, quantity=Decimal("1"))],
    )
    with pytest.raises(ERPException, match="aynı müşteriye"):
        await svc.create_and_post(payload, user_id=None)


@pytest.mark.asyncio
async def test_multi_order_invoice_rejects_required_delivery_policy(monkeypatch: pytest.MonkeyPatch) -> None:
    partner = uuid.uuid4()
    wh = uuid.uuid4()
    o1 = _make_order(partner_id=partner, warehouse_id=wh)
    o2 = _make_order(partner_id=partner, warehouse_id=wh, policy="REQUIRED")
    svc = _build_service([o1, o2], monkeypatch)

    payload = SalesInvoiceCreate(
        sales_order_id=o1.id,
        sales_order_ids=[o1.id, o2.id],
        invoice_date=date(2026, 5, 19),
        lines=[SalesInvoiceLineInput(sales_order_line_id=o1.lines[0].id, quantity=Decimal("1"))],
    )
    with pytest.raises(ERPException, match="teslimat"):
        await svc.create_and_post(payload, user_id=None)
