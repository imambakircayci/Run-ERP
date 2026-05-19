"""İade faturası onayı — stok 603 (doğrudan iade) ve CUSTOMER_SALES_RETURN_INVOICE (servis, sahte oturum)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.sales_invoice_service import SalesInvoiceService


@pytest.mark.asyncio
async def test_post_standalone_source_credit_note_posts_stock_603_and_partner_credit_voucher(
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
        sales_order_line_id=None,
        quantity=Decimal("5"),
    )

    cn = SimpleNamespace(
        id=cn_id,
        sales_order_id=None,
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
        sales_order_id=None,
        status="POSTED",
        warehouse_id=wh_id,
        lines=[src_line],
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
    credit_mock = AsyncMock()
    monkeypatch.setattr(svc, "_auto_post_partner_credit_voucher", credit_mock)

    out = await svc.post_credit_note(cn_id, user_id=user_id)

    assert out.status == "POSTED"
    svc._stock.post_sales_credit_note_603.assert_awaited_once()
    stock_kw = svc._stock.post_sales_credit_note_603.call_args.kwargs
    assert stock_kw["material_id"] == mat_id
    assert stock_kw["quantity"] == Decimal("1")
    assert stock_kw["warehouse_id"] == wh_id
    credit_mock.assert_awaited_once()
    ckw = credit_mock.call_args.kwargs
    assert ckw["partner_id"] == partner_id
    assert ckw["source_invoice_id"] == src_id
