"""İade tavanı (taslaklar dahil) ve iade faturası e-Fatura işaretleme (stub)."""

from __future__ import annotations

import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ERPException
from app.schemas.sales import SalesReturnOrderDraftCreate
from app.services.sales_invoice_service import SalesInvoiceService
from app.services.sales_order_service import SalesOrderService


@pytest.mark.asyncio
async def test_mark_e_invoice_sent_accepts_posted_credit_note() -> None:
    session = MagicMock()
    session.flush = AsyncMock()
    inv_id = uuid.uuid4()
    inv = SimpleNamespace(
        id=inv_id,
        invoice_kind="CREDIT_NOTE",
        status="POSTED",
        e_invoice_uuid="",
        e_invoice_sent_at=None,
        e_invoice_status="",
        e_invoice_type="",
    )

    async def fake_execute(stmt):  # noqa: ANN001
        _ = stmt
        r = MagicMock()
        r.scalar_one_or_none = lambda: inv
        return r

    session.execute = fake_execute
    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    out = await svc.mark_e_invoice_sent(inv_id)
    assert out.e_invoice_sent_at is not None
    assert (out.e_invoice_uuid or "").strip() != ""


@pytest.mark.asyncio
async def test_validate_credit_lines_uses_allocated_map() -> None:
    session = MagicMock()
    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    lid = uuid.uuid4()
    src_line = SimpleNamespace(id=lid, line_no=1, quantity=Decimal("10"))
    src = SimpleNamespace(lines=[src_line])
    item = SimpleNamespace(source_invoice_line_id=lid, quantity=Decimal("4"))
    allocated = {lid: Decimal("8")}
    with pytest.raises(ERPException) as exc:
        svc._validate_credit_lines_against_source(src, [item], allocated_map=allocated)
    assert "üst sınır" in str(exc.value.detail).lower() or "aşıyor" in str(exc.value.detail).lower()


@pytest.mark.asyncio
async def test_validate_credit_lines_for_return_order_finance_restores_ro_drafts() -> None:
    """Global allocated dolu görünse bile aynı iade siparişine ait taslaklar G−R ile düşülür; teslimat tavanı ile kesişir."""
    session = MagicMock()
    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    lid = uuid.uuid4()
    src_line = SimpleNamespace(
        id=lid,
        line_no=2,
        quantity=Decimal("10"),
        material_number_snapshot="YM-000003",
        material_name_snapshot=None,
    )
    src = SimpleNamespace(id=uuid.uuid4(), lines=[src_line])
    ro = SimpleNamespace(
        id=uuid.uuid4(),
        order_kind="RETURN",
        delivery_note_policy="REQUIRED",
        lines=[
            SimpleNamespace(
                line_kind="NORMAL",
                source_invoice_line_id=lid,
                delivered_quantity=Decimal("5"),
                invoiced_quantity=Decimal("0"),
            ),
        ],
    )
    item = SimpleNamespace(source_invoice_line_id=lid, quantity=Decimal("3"))
    svc._allocated_return_qty_by_source_line = AsyncMock(return_value={lid: Decimal("10")})
    svc.credited_qty_by_return_order_for_source_invoice = AsyncMock(return_value={lid: Decimal("10")})
    await svc._validate_credit_lines_for_return_order(src, [item], ro, exclude_credit_header_id=None)


@pytest.mark.asyncio
async def test_validate_credit_lines_for_return_order_rejects_over_delivery_open() -> None:
    session = MagicMock()
    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    lid = uuid.uuid4()
    src_line = SimpleNamespace(
        id=lid,
        line_no=2,
        quantity=Decimal("10"),
        material_number_snapshot="YM-000003",
        material_name_snapshot=None,
    )
    src = SimpleNamespace(id=uuid.uuid4(), lines=[src_line])
    ro = SimpleNamespace(
        id=uuid.uuid4(),
        order_kind="RETURN",
        delivery_note_policy="REQUIRED",
        lines=[
            SimpleNamespace(
                line_kind="NORMAL",
                source_invoice_line_id=lid,
                delivered_quantity=Decimal("5"),
                invoiced_quantity=Decimal("0"),
            ),
        ],
    )
    item = SimpleNamespace(source_invoice_line_id=lid, quantity=Decimal("6"))
    svc._allocated_return_qty_by_source_line = AsyncMock(return_value={lid: Decimal("0")})
    svc.credited_qty_by_return_order_for_source_invoice = AsyncMock(return_value={lid: Decimal("0")})
    with pytest.raises(ERPException) as exc:
        await svc._validate_credit_lines_for_return_order(src, [item], ro, exclude_credit_header_id=None)
    detail = str(exc.value.detail).lower()
    assert "üst sınır" in detail or "aşıyor" in detail
    assert "teslimat" in detail


@pytest.mark.asyncio
async def test_validate_credit_lines_for_return_order_counts_package_component_delivery_open() -> None:
    """PACKAGE_COMPONENT satırlar teslim−fatura açığını oluşturur; NORMAL dışında bırakılırsa tavan 0 yanlış uyarısı çıkar."""
    session = MagicMock()
    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    lid = uuid.uuid4()
    src_line = SimpleNamespace(
        id=lid,
        line_no=2,
        quantity=Decimal("75"),
        material_number_snapshot="HM-000009",
        material_name_snapshot=None,
    )
    src = SimpleNamespace(id=uuid.uuid4(), lines=[src_line])
    ro = SimpleNamespace(
        id=uuid.uuid4(),
        order_kind="RETURN",
        delivery_note_policy="REQUIRED",
        lines=[
            SimpleNamespace(
                line_kind="PACKAGE_COMPONENT",
                source_invoice_line_id=lid,
                delivered_quantity=Decimal("50"),
                invoiced_quantity=Decimal("0"),
                quantity=Decimal("50"),
            ),
        ],
    )
    item = SimpleNamespace(source_invoice_line_id=lid, quantity=Decimal("50"))
    svc._allocated_return_qty_by_source_line = AsyncMock(return_value={lid: Decimal("0")})
    svc.credited_qty_by_return_order_for_source_invoice = AsyncMock(return_value={lid: Decimal("0")})
    await svc._validate_credit_lines_for_return_order(src, [item], ro, exclude_credit_header_id=None)


@pytest.mark.asyncio
async def test_create_return_order_rejects_standalone_invoice() -> None:
    session = MagicMock()
    session.flush = AsyncMock()
    inv_id = uuid.uuid4()
    inv = SimpleNamespace(
        id=inv_id,
        status="POSTED",
        invoice_kind="STANDARD",
        sales_order_id=None,
        lines=[],
    )

    async def fake_execute(stmt):  # noqa: ANN001
        _ = stmt
        r = MagicMock()
        r.scalar_one_or_none = lambda: inv
        return r

    session.execute = fake_execute
    svc = SalesOrderService(session, tenant_id=uuid.uuid4())
    with pytest.raises(ERPException) as exc:
        await svc.create_return_order_draft_from_invoice(
            SalesReturnOrderDraftCreate(source_invoice_id=inv_id),
            user_id=uuid.uuid4(),
        )
    assert "serbest" in str(exc.value.detail).lower() or "siparişe bağlı olmayan" in str(exc.value.detail).lower()
