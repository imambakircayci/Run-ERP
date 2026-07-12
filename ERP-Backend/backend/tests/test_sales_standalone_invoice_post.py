"""Serbest satış faturası onayı — stok 601 ve cari fiş çağrıları (servis, sahte oturum)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.sales_invoice_service import SalesInvoiceService


@pytest.mark.asyncio
async def test_post_standalone_invoice_calls_stock_601_and_partner_voucher(monkeypatch: pytest.MonkeyPatch) -> None:
    session = MagicMock()
    session.flush = AsyncMock()
    session.refresh = AsyncMock()

    tenant_id = uuid.uuid4()
    user_id = uuid.uuid4()
    inv_id = uuid.uuid4()
    partner_id = uuid.uuid4()
    mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()
    line_db_id = uuid.uuid4()

    line = SimpleNamespace(
        id=line_db_id,
        line_no=1,
        created_at=datetime.now(timezone.utc),
        material_id=mat_id,
        unit_of_measure_id=uom_id,
        quantity=Decimal("2"),
        unit_price=Decimal("10"),
        line_discount_percent=None,
        line_discount_amount=None,
        vat_rate=Decimal("20"),
        otv_rate=Decimal("0"),
        material_number_snapshot="M1",
        material_name_snapshot="Mat 1",
    )
    inv = SimpleNamespace(
        id=inv_id,
        sales_order_id=None,
        status="DRAFT",
        invoice_kind="STANDARD",
        partner_id=partner_id,
        currency_code="TRY",
        exchange_rate=None,
        exchange_rate_date=None,
        due_date=date(2026, 5, 15),
        invoice_date=date(2026, 5, 1),
        document_no="4000000999",
        warehouse_id=wh_id,
        lines=[line],
    )

    result_mock = MagicMock()
    result_mock.scalar_one_or_none = MagicMock(return_value=inv)
    session.execute = AsyncMock(return_value=result_mock)

    svc = SalesInvoiceService(session, tenant_id=tenant_id)
    svc._mat_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(stock_management_enabled=True))  # type: ignore[method-assign]
    # Cari kullanım kapısı (assert_partner_usable, "sales"): aktif + müşteri rolü + satış bloğu yok.
    svc._partner_repo.get_by_id = AsyncMock(  # type: ignore[method-assign]
        return_value=SimpleNamespace(
            status="ACTIVE",
            is_customer=True,
            customer_json={},
            code="C1",
            legal_name="Müşteri 1",
        ),
    )
    svc._stock.post_sales_delivery_601 = AsyncMock()  # type: ignore[method-assign]

    voucher_mock = AsyncMock()
    monkeypatch.setattr(svc, "_auto_post_partner_debit_voucher", voucher_mock)

    async def _noop_price_history(*_a, **_kw):
        return None

    monkeypatch.setattr(
        "app.services.sales_invoice_service.record_sales_order_line_price_event",
        _noop_price_history,
    )

    out = await svc.post_standalone_invoice(inv_id, user_id=user_id)

    assert out.status == "POSTED"
    svc._stock.post_sales_delivery_601.assert_awaited_once()
    voucher_mock.assert_awaited_once()
    call_kw = voucher_mock.call_args.kwargs
    assert call_kw["partner_id"] == partner_id
    assert call_kw["currency_code"] == "TRY"
    assert call_kw["order_id_for_meta"] is None
