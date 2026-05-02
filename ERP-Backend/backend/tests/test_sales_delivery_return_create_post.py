"""RETURN teslimat create_and_post — 603 giriş, 601 yok (plan qa-post-save doğrulama)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.schemas.sales import SalesDeliveryCreate, SalesDeliveryLineInput
from app.services.sales_delivery_service import SalesDeliveryService


@pytest.mark.asyncio
async def test_create_and_post_return_order_uses_stock_603_not_601(monkeypatch: pytest.MonkeyPatch) -> None:
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    tenant_id = uuid.uuid4()
    oid = uuid.uuid4()
    lid = uuid.uuid4()
    mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()
    partner_id = uuid.uuid4()

    order = SimpleNamespace(
        id=oid,
        partner_id=partner_id,
        status="CONFIRMED",
        currency_code="TRY",
        delivery_note_policy="REQUIRED",
        order_kind="RETURN",
        warehouse_id=wh_id,
        source_invoice_id=None,
        reference_no="REF",
        lines=[
            SimpleNamespace(
                id=lid,
                line_no=1,
                line_kind="NORMAL",
                parent_line_id=None,
                material_id=mat_id,
                unit_of_measure_id=uom_id,
                quantity=Decimal("5"),
                delivered_quantity=Decimal("0"),
                invoiced_quantity=Decimal("0"),
                unit_price=Decimal("10"),
                source_invoice_line_id=None,
            ),
        ],
    )

    svc = SalesDeliveryService(session, tenant_id=tenant_id)
    svc._load_order = AsyncMock(return_value=order)  # type: ignore[method-assign]

    svc._mat_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(stock_management_enabled=True, bundle_type=None))  # type: ignore[method-assign]

    stock_601 = AsyncMock()
    stock_603 = AsyncMock()
    svc._stock.post_sales_delivery_601 = stock_601  # type: ignore[method-assign]
    svc._stock.post_return_delivery_603 = stock_603  # type: ignore[method-assign]

    async def noop_price(*_args: object, **_kwargs: object) -> None:
        return None

    monkeypatch.setattr(
        "app.services.sales_delivery_service.record_sales_order_line_price_event",
        noop_price,
    )

    payload = SalesDeliveryCreate(
        sales_order_id=oid,
        delivery_date=date(2026, 5, 2),
        document_no="3000999999",
        transport_method="OWN_VEHICLE",
        warehouse_id=wh_id,
        lines=[SalesDeliveryLineInput(sales_order_line_id=lid, quantity=Decimal("2"))],
        ship_to_address_snapshot="Ship address line",
    )

    out = await svc.create_and_post(payload, user_id=None)

    assert out.status == "POSTED"
    stock_603.assert_awaited_once()
    stock_601.assert_not_called()

    hdr_call = svc._stock.post_return_delivery_603.await_args
    assert hdr_call.kwargs["material_id"] == mat_id
    assert hdr_call.kwargs["quantity"] == Decimal("2")
    assert hdr_call.kwargs["warehouse_id"] == wh_id

    assert order.status == "PARTIALLY_DELIVERED"
    ln0 = order.lines[0]
    assert ln0.delivered_quantity == Decimal("2")


@pytest.mark.asyncio
async def test_create_and_post_normal_order_calls_601_not_603(monkeypatch: pytest.MonkeyPatch) -> None:
    """Regression: NORMAL teslimatta 603 çağrılmaz."""
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    tenant_id = uuid.uuid4()
    oid = uuid.uuid4()
    lid = uuid.uuid4()
    mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()

    order = SimpleNamespace(
        id=oid,
        partner_id=uuid.uuid4(),
        status="CONFIRMED",
        currency_code="TRY",
        delivery_note_policy="REQUIRED",
        order_kind="NORMAL",
        warehouse_id=wh_id,
        lines=[
            SimpleNamespace(
                id=lid,
                line_no=1,
                created_at=datetime.now(timezone.utc),
                line_kind="NORMAL",
                parent_line_id=None,
                material_id=mat_id,
                unit_of_measure_id=uom_id,
                quantity=Decimal("5"),
                delivered_quantity=Decimal("0"),
                invoiced_quantity=Decimal("0"),
                unit_price=None,
                source_invoice_line_id=None,
            ),
        ],
    )

    svc = SalesDeliveryService(session, tenant_id=tenant_id)
    svc._load_order = AsyncMock(return_value=order)  # type: ignore[method-assign]
    svc._mat_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(stock_management_enabled=True, bundle_type=None))  # type: ignore[method-assign]

    stock_601 = AsyncMock()
    stock_603 = AsyncMock()
    svc._stock.post_sales_delivery_601 = stock_601  # type: ignore[method-assign]
    svc._stock.post_return_delivery_603 = stock_603  # type: ignore[method-assign]

    async def noop_consume(*_a: object, **_k: object) -> None:
        return None

    monkeypatch.setattr(
        "app.services.sales_delivery_service._consume_reservation_for_line",
        noop_consume,
    )
    monkeypatch.setattr(
        "app.services.sales_delivery_service.record_sales_order_line_price_event",
        noop_consume,
    )

    payload = SalesDeliveryCreate(
        sales_order_id=oid,
        delivery_date=date(2026, 5, 2),
        document_no="3000888888",
        transport_method="OWN_VEHICLE",
        warehouse_id=wh_id,
        lines=[SalesDeliveryLineInput(sales_order_line_id=lid, quantity=Decimal("1"))],
        ship_to_address_snapshot="Addr",
    )

    await svc.create_and_post(payload, user_id=None)

    stock_601.assert_awaited_once()
    stock_603.assert_not_called()


@pytest.mark.asyncio
async def test_create_and_post_return_order_with_source_invoice_id_ok(monkeypatch: pytest.MonkeyPatch) -> None:
    """Kaynak fatura bağlı iade siparişinde teslimat, sipariş satırı açık miktarına göre kaydedilir."""
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    tenant_id = uuid.uuid4()
    oid = uuid.uuid4()
    lid = uuid.uuid4()
    src_inv = uuid.uuid4()
    src_ln = uuid.uuid4()
    mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()

    order = SimpleNamespace(
        id=oid,
        partner_id=uuid.uuid4(),
        status="CONFIRMED",
        currency_code="TRY",
        delivery_note_policy="REQUIRED",
        order_kind="RETURN",
        warehouse_id=wh_id,
        source_invoice_id=src_inv,
        reference_no="REF",
        lines=[
            SimpleNamespace(
                id=lid,
                line_no=1,
                line_kind="NORMAL",
                parent_line_id=None,
                material_id=mat_id,
                unit_of_measure_id=uom_id,
                quantity=Decimal("5"),
                delivered_quantity=Decimal("0"),
                invoiced_quantity=Decimal("0"),
                unit_price=Decimal("10"),
                source_invoice_line_id=src_ln,
            ),
        ],
    )

    svc = SalesDeliveryService(session, tenant_id=tenant_id)
    svc._load_order = AsyncMock(return_value=order)  # type: ignore[method-assign]
    svc._mat_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(stock_management_enabled=True, bundle_type=None))  # type: ignore[method-assign]

    stock_603 = AsyncMock()
    svc._stock.post_sales_delivery_601 = AsyncMock()  # type: ignore[method-assign]
    svc._stock.post_return_delivery_603 = stock_603  # type: ignore[method-assign]

    async def noop_price(*_args: object, **_kwargs: object) -> None:
        return None

    monkeypatch.setattr(
        "app.services.sales_delivery_service.record_sales_order_line_price_event",
        noop_price,
    )

    payload = SalesDeliveryCreate(
        sales_order_id=oid,
        delivery_date=date(2026, 5, 2),
        document_no="3000777777",
        transport_method="OWN_VEHICLE",
        warehouse_id=wh_id,
        lines=[SalesDeliveryLineInput(sales_order_line_id=lid, quantity=Decimal("5"))],
        ship_to_address_snapshot="Addr",
    )

    out = await svc.create_and_post(payload, user_id=None)

    assert out.status == "POSTED"
    stock_603.assert_awaited_once()
