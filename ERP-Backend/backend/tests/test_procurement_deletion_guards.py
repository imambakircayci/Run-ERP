"""Satınalma zinciri için silme/kilit regresyon testleri (servis katmanı)."""

from __future__ import annotations

import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ERPException
from app.services.purchase_order_service import PurchaseOrderService
from app.services.purchase_receipt_service import PurchaseReceiptService
from app.services.purchase_requisition_service import PurchaseRequisitionService


@pytest.mark.asyncio
async def test_requisition_delete_blocks_when_approved_has_linked_po() -> None:
    """Onaylı talep; SAS başlığında veya sipariş satırında talep kullanımı varsa silinemez (çoklu SAT dahil)."""
    session = MagicMock()
    session.delete = AsyncMock()
    session.flush = AsyncMock()
    svc = PurchaseRequisitionService(session)

    req_id = uuid.uuid4()
    row = SimpleNamespace(id=req_id, status="approved")
    svc._repo.get_with_lines = AsyncMock(return_value=row)  # type: ignore[method-assign]
    svc._po_repo.requisition_ids_with_linked_po = AsyncMock(return_value={req_id})  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.delete_requisition(req_id)

    assert exc.value.status_code == 409
    assert "SAS" in (exc.value.detail or "")
    session.delete.assert_not_called()


@pytest.mark.asyncio
async def test_purchase_order_delete_blocks_when_linked_receipt_exists() -> None:
    session = MagicMock()
    session.delete = AsyncMock()
    session.flush = AsyncMock()
    svc = PurchaseOrderService(session)

    order_id = uuid.uuid4()
    line = SimpleNamespace(received_quantity=Decimal("0"))
    row = SimpleNamespace(id=order_id, status="open", lines=[line])
    svc._header_repo.get_with_lines = AsyncMock(return_value=row)  # type: ignore[method-assign]
    svc._header_repo.header_ids_with_posted_purchase_receipt_links = AsyncMock(return_value={order_id})  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.delete_open(order_id)

    assert exc.value.status_code == 409
    assert "mal kabul" in (exc.value.detail or "").lower()
    session.delete.assert_not_called()


@pytest.mark.asyncio
async def test_posted_receipt_delete_reverses_stock_and_deletes_header() -> None:
    session = MagicMock()
    session.execute = AsyncMock()
    session.delete = AsyncMock()
    session.flush = AsyncMock()
    tenant_id = uuid.uuid4()
    svc = PurchaseReceiptService(session, tenant_id=tenant_id)

    receipt_id = uuid.uuid4()
    movement_id = uuid.uuid4()
    line = SimpleNamespace(
        id=uuid.uuid4(),
        line_no=1,
        material_id=uuid.uuid4(),
        stock_movement_id=movement_id,
        purchase_order_line_id=None,
        quantity=Decimal("2"),
    )
    header = SimpleNamespace(id=receipt_id, status="posted", kind="STANDARD", lines=[line])

    svc._header_repo.get_with_lines = AsyncMock(return_value=header)  # type: ignore[method-assign]
    svc._has_supplier_purchase_invoice_lock = AsyncMock(return_value=False)  # type: ignore[method-assign]
    svc._header_repo.has_active_returns = AsyncMock(return_value=False)  # type: ignore[method-assign]
    svc._stock.reverse_goods_receipt_101 = AsyncMock()  # type: ignore[method-assign]
    svc._refresh_material_purchase_aggregates = AsyncMock()  # type: ignore[method-assign]

    user_id = uuid.uuid4()
    await svc.delete_posted(receipt_id, user_id=user_id)

    svc._stock.reverse_goods_receipt_101.assert_awaited_once_with(
        original_movement_101_id=movement_id,
        user_id=user_id,
    )
    session.delete.assert_awaited_once_with(header)


@pytest.mark.asyncio
async def test_posted_receipt_delete_blocks_when_supplier_invoice_lock_exists() -> None:
    session = MagicMock()
    session.delete = AsyncMock()
    session.flush = AsyncMock()
    tenant_id = uuid.uuid4()
    svc = PurchaseReceiptService(session, tenant_id=tenant_id)

    receipt_id = uuid.uuid4()
    header = SimpleNamespace(id=receipt_id, status="posted", kind="STANDARD", lines=[SimpleNamespace(line_no=1)])
    svc._header_repo.get_with_lines = AsyncMock(return_value=header)  # type: ignore[method-assign]
    svc._has_supplier_purchase_invoice_lock = AsyncMock(return_value=True)  # type: ignore[method-assign]
    svc._header_repo.has_active_returns = AsyncMock(return_value=False)  # type: ignore[method-assign]
    svc._stock.reverse_goods_receipt_101 = AsyncMock()  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.delete_posted(receipt_id, user_id=uuid.uuid4())

    assert exc.value.status_code == 409
    assert "faturası" in (exc.value.detail or "")
    svc._stock.reverse_goods_receipt_101.assert_not_called()
    session.delete.assert_not_called()


@pytest.mark.asyncio
async def test_delete_supplier_invoice_clears_flag_and_deletes_voucher(monkeypatch: pytest.MonkeyPatch) -> None:
    session = MagicMock()
    session.flush = AsyncMock()
    tenant_id = uuid.uuid4()
    svc = PurchaseReceiptService(session, tenant_id=tenant_id)

    receipt_id = uuid.uuid4()
    voucher_id = uuid.uuid4()
    header = SimpleNamespace(
        id=receipt_id,
        status="posted",
        kind="STANDARD",
        supplier_purchase_invoice_no="SUP-001",
        purchase_invoice_document_no="SAF-2026-0001",
        supplier_purchase_invoice_group_id=None,
        supplier_purchase_invoice_primary_receipt_id=None,
        supplier_invoice_date=None,
        lines=[],
    )
    svc._header_repo.get_with_lines = AsyncMock(return_value=header)  # type: ignore[method-assign]
    svc._header_repo.has_active_returns = AsyncMock(return_value=False)  # type: ignore[method-assign]
    svc._voucher_ids_for_supplier_purchase_invoice = AsyncMock(return_value=[voucher_id])  # type: ignore[method-assign]

    cancel_mock = AsyncMock()
    delete_mock = AsyncMock()

    class FakeVoucherEntryService:
        def __init__(self, _session):
            pass

        async def cancel(self, vid: uuid.UUID):
            await cancel_mock(vid)

        async def delete_voucher(self, vid: uuid.UUID):
            await delete_mock(vid)

    import app.services.purchase_receipt_service as purchase_receipt_service_module

    monkeypatch.setattr(purchase_receipt_service_module, "VoucherEntryService", FakeVoucherEntryService)

    out = await svc.delete_supplier_purchase_invoice(receipt_id)

    cancel_mock.assert_awaited_once_with(voucher_id)
    delete_mock.assert_awaited_once_with(voucher_id)
    assert header.supplier_purchase_invoice_no is None
    assert out is header
