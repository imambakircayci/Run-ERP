"""İade akışı: RETURN teslimat 603 referansı, kredi notunda çift 603 önleme, return_coverage."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.sales_invoice_service import SalesInvoiceService
from app.services.sales_order_service import SalesOrderService
from app.services.stock_service import StockService


@pytest.mark.asyncio
async def test_post_credit_note_skips_stock_603_when_return_order_with_required_delivery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    tenant_id = uuid.uuid4()
    user_id = uuid.uuid4()
    cn_id = uuid.uuid4()
    src_id = uuid.uuid4()
    partner_id = uuid.uuid4()
    mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()
    src_line_id = uuid.uuid4()
    orig_order_id = uuid.uuid4()
    return_order_id = uuid.uuid4()
    order_line_id = uuid.uuid4()

    cn_line = SimpleNamespace(
        id=uuid.uuid4(),
        line_no=1,
        created_at=datetime.now(timezone.utc),
        source_invoice_line_id=src_line_id,
        material_id=mat_id,
        unit_of_measure_id=uom_id,
        quantity=Decimal("1"),
        unit_price=Decimal("100"),
        line_discount_percent=None,
        line_discount_amount=None,
        vat_rate=Decimal("20"),
        otv_rate=Decimal("0"),
        material_number_snapshot="M1",
        material_name_snapshot="Mat 1",
    )

    src_line = SimpleNamespace(
        id=src_line_id,
        line_no=1,
        sales_order_line_id=order_line_id,
        quantity=Decimal("5"),
    )

    cn = SimpleNamespace(
        id=cn_id,
        sales_order_id=return_order_id,
        status="DRAFT",
        invoice_kind="CREDIT_NOTE",
        source_invoice_id=src_id,
        partner_id=partner_id,
        currency_code="TRY",
        exchange_rate=None,
        invoice_date=date(2026, 5, 1),
        document_no="4000001001",
        due_date=None,
        warehouse_id=wh_id,
        lines=[cn_line],
    )
    src = SimpleNamespace(
        id=src_id,
        sales_order_id=orig_order_id,
        status="POSTED",
        warehouse_id=wh_id,
        lines=[src_line],
    )

    orig_order = SimpleNamespace(
        id=orig_order_id,
        delivery_note_policy="REQUIRED",
        order_kind="STANDARD",
        lines=[
            SimpleNamespace(
                id=order_line_id,
                line_kind="NORMAL",
                material_id=mat_id,
                parent_line_id=None,
                invoiced_quantity=Decimal("5"),
                quantity=Decimal("5"),
            ),
        ],
    )
    linked_return_order = SimpleNamespace(
        id=return_order_id,
        order_kind="RETURN",
        source_invoice_id=src_id,
        delivery_note_policy="REQUIRED",
        lines=[
            SimpleNamespace(
                line_kind="NORMAL",
                material_id=mat_id,
                source_invoice_line_id=src_line_id,
                delivered_quantity=Decimal("3"),
                invoiced_quantity=Decimal("0"),
            ),
        ],
    )

    calls: list[str] = []

    async def fake_execute(stmt):  # noqa: ANN001
        _ = stmt
        r = MagicMock()

        def _scalar_one_or_none():
            calls.append("scalar")
            if len(calls) == 1:
                return cn
            if len(calls) == 2:
                return src
            return None

        r.scalar_one_or_none = _scalar_one_or_none
        return r

    session.execute = fake_execute

    svc = SalesInvoiceService(session, tenant_id=tenant_id)
    svc._already_returned_qty_by_source_line = AsyncMock(return_value={})  # type: ignore[method-assign]
    svc._stock.get_default_warehouse_id = AsyncMock(return_value=wh_id)  # type: ignore[method-assign]
    svc._mat_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(stock_management_enabled=True, bundle_type=None))  # type: ignore[method-assign]
    svc._stock.post_sales_credit_note_603 = AsyncMock()  # type: ignore[method-assign]

    async def load_order(oid: uuid.UUID):  # noqa: ANN401
        if oid == return_order_id:
            return linked_return_order
        if oid == orig_order_id:
            return orig_order
        return None

    svc._load_order = AsyncMock(side_effect=load_order)  # type: ignore[method-assign]
    svc._recalculate_order_status_after_invoice_change = AsyncMock()  # type: ignore[method-assign]

    credit_mock = AsyncMock()
    monkeypatch.setattr(svc, "_auto_post_partner_credit_voucher", credit_mock)

    out = await svc.post_credit_note(cn_id, user_id=user_id)

    assert out.status == "POSTED"
    svc._stock.post_sales_credit_note_603.assert_not_called()
    credit_mock.assert_awaited_once()


@pytest.mark.asyncio
async def test_return_order_validation_allows_package_root_and_checks_component_source() -> None:
    session = MagicMock()
    tenant_id = uuid.uuid4()
    source_invoice_id = uuid.uuid4()
    source_line_id = uuid.uuid4()
    root_id = uuid.uuid4()

    header = SimpleNamespace(
        order_kind="RETURN",
        source_invoice_id=source_invoice_id,
        lines=[
            SimpleNamespace(
                id=root_id,
                line_no=1,
                line_kind="PACKAGE_ROOT",
                parent_line_id=None,
                source_invoice_line_id=None,
                quantity=Decimal("1"),
            ),
            SimpleNamespace(
                id=uuid.uuid4(),
                line_no=2,
                line_kind="PACKAGE_COMPONENT",
                parent_line_id=root_id,
                source_invoice_line_id=source_line_id,
                quantity=Decimal("2"),
            ),
        ],
    )

    svc = SalesOrderService(session, tenant_id=tenant_id)
    svc._source_invoice_return_caps_by_line = AsyncMock(  # type: ignore[method-assign]
        return_value={source_line_id: (Decimal("2"), Decimal("0"), Decimal("2"))},
    )

    await svc._validate_return_order_lines_against_source(header)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_post_direct_credit_note_posts_stock_603_even_when_source_order_used_delivery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    tenant_id = uuid.uuid4()
    user_id = uuid.uuid4()
    cn_id = uuid.uuid4()
    src_id = uuid.uuid4()
    partner_id = uuid.uuid4()
    mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()
    src_line_id = uuid.uuid4()
    orig_order_id = uuid.uuid4()
    order_line_id = uuid.uuid4()

    cn_line = SimpleNamespace(
        id=uuid.uuid4(),
        line_no=1,
        created_at=datetime.now(timezone.utc),
        source_invoice_line_id=src_line_id,
        material_id=mat_id,
        unit_of_measure_id=uom_id,
        quantity=Decimal("2"),
        unit_price=Decimal("100"),
        line_discount_percent=None,
        line_discount_amount=None,
        vat_rate=Decimal("20"),
        otv_rate=Decimal("0"),
        material_number_snapshot="M1",
        material_name_snapshot="Mat 1",
    )
    src_line = SimpleNamespace(id=src_line_id, line_no=1, sales_order_line_id=order_line_id, quantity=Decimal("5"))
    cn = SimpleNamespace(
        id=cn_id,
        sales_order_id=orig_order_id,
        status="DRAFT",
        invoice_kind="CREDIT_NOTE",
        source_invoice_id=src_id,
        partner_id=partner_id,
        currency_code="TRY",
        exchange_rate=None,
        invoice_date=date(2026, 5, 1),
        document_no="4000001002",
        due_date=None,
        warehouse_id=wh_id,
        lines=[cn_line],
    )
    src = SimpleNamespace(id=src_id, sales_order_id=orig_order_id, status="POSTED", warehouse_id=wh_id, lines=[src_line])
    orig_order = SimpleNamespace(
        id=orig_order_id,
        delivery_note_policy="REQUIRED",
        order_kind="STANDARD",
        warehouse_id=wh_id,
        lines=[
            SimpleNamespace(
                id=order_line_id,
                line_kind="NORMAL",
                material_id=mat_id,
                parent_line_id=None,
                invoiced_quantity=Decimal("5"),
                quantity=Decimal("5"),
                unit_of_measure_id=uom_id,
            ),
        ],
    )

    calls: list[str] = []

    async def fake_execute(stmt):  # noqa: ANN001
        _ = stmt
        r = MagicMock()

        def _scalar_one_or_none():
            calls.append("scalar")
            if len(calls) == 1:
                return cn
            if len(calls) == 2:
                return src
            return None

        r.scalar_one_or_none = _scalar_one_or_none
        return r

    session.execute = fake_execute

    svc = SalesInvoiceService(session, tenant_id=tenant_id)
    svc._allocated_return_qty_by_source_line = AsyncMock(return_value={})  # type: ignore[method-assign]
    svc._validate_credit_lines_against_source = MagicMock()  # type: ignore[method-assign]
    svc._stock.get_default_warehouse_id = AsyncMock(return_value=wh_id)  # type: ignore[method-assign]
    svc._mat_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(stock_management_enabled=True, bundle_type=None))  # type: ignore[method-assign]
    svc._stock.post_sales_credit_note_603 = AsyncMock()  # type: ignore[method-assign]
    svc._restore_reservation_for_invoice_line = AsyncMock()  # type: ignore[method-assign]
    svc._load_order = AsyncMock(return_value=orig_order)  # type: ignore[method-assign]
    svc._recalculate_order_status_after_invoice_change = AsyncMock()  # type: ignore[method-assign]

    credit_mock = AsyncMock()
    monkeypatch.setattr(svc, "_auto_post_partner_credit_voucher", credit_mock)

    out = await svc.post_credit_note(cn_id, user_id=user_id)

    assert out.status == "POSTED"
    svc._stock.post_sales_credit_note_603.assert_awaited_once()
    credit_mock.assert_awaited_once()


@pytest.mark.asyncio
async def test_return_coverage_partial_full_and_none() -> None:
    session = MagicMock()
    tenant_id = uuid.uuid4()
    inv_a = uuid.uuid4()
    inv_b = uuid.uuid4()
    inv_empty = uuid.uuid4()
    lid1 = uuid.uuid4()
    lid2 = uuid.uuid4()
    lid3 = uuid.uuid4()

    n = {"i": 0}

    async def fake_execute(stmt):  # noqa: ANN001
        _ = stmt
        n["i"] += 1
        r = MagicMock()
        if n["i"] == 1:
            r.all = lambda: [
                (lid1, inv_a, Decimal("10")),
                (lid2, inv_a, Decimal("5")),
                (lid3, inv_b, Decimal("2")),
            ]
        else:
            r.all = lambda: [
                (lid1, Decimal("10")),
                (lid2, Decimal("2")),
                (lid3, Decimal("2")),
            ]
        return r

    session.execute = fake_execute

    svc = SalesInvoiceService(session, tenant_id=tenant_id)
    out = await svc.return_coverage_for_standard_posted_ids([inv_a, inv_b, inv_empty])
    assert out[inv_a] == "PARTIAL"
    assert out[inv_b] == "FULL"
    assert out[inv_empty] == "NONE"


@pytest.mark.asyncio
async def test_post_return_delivery_603_sets_movement_and_reference() -> None:
    session = MagicMock()
    tenant_id = uuid.uuid4()
    captured: dict[str, str] = {}

    async def fake_internal(body, *, user_id=None):  # noqa: ANN001, ARG001
        captured["movement_type"] = body.movement_type
        captured["reference_type"] = body.reference_type or ""
        return MagicMock()

    svc = StockService(session, tenant_id=tenant_id)
    svc._post_movement_internal = fake_internal  # type: ignore[method-assign]

    await svc.post_return_delivery_603(
        material_id=uuid.uuid4(),
        quantity=Decimal("1"),
        unit_of_measure_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        reference_id=uuid.uuid4(),
        user_id=None,
    )

    assert captured["movement_type"] == "603"
    assert captured["reference_type"] == "SALES_RETURN_DELIVERY"
