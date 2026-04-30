"""SAS oluşturma: talep satırı referans tutarı (miktar × talep birim fiyatı) tavanı."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ERPException
from app.models.finance.branch import Branch
from app.schemas.procurement import PurchaseOrderCreate, PurchaseOrderLineCreate
from app.services.purchase_order_service import PurchaseOrderService


@pytest.mark.asyncio
async def test_create_rejects_when_order_amount_exceeds_pr_reference_total() -> None:
    session = MagicMock()
    session.add = MagicMock()
    session.flush = AsyncMock()

    pr_id = uuid.uuid4()
    pr_line_id = uuid.uuid4()
    mid = uuid.uuid4()
    uomid = uuid.uuid4()
    partner_id = uuid.uuid4()
    branch_id = uuid.uuid4()
    wh_id = uuid.uuid4()

    pr_line = SimpleNamespace(
        id=pr_line_id,
        line_no=1,
        quantity=Decimal("10"),
        unit_price=Decimal("1000"),
        material_id=mid,
        unit_of_measure_id=uomid,
    )
    pr_header = SimpleNamespace(id=pr_id, status="approved", document_no="SAT-2026-000001", lines=[pr_line])

    async def session_get(model, pk):
        if model is Branch and pk == branch_id:
            return SimpleNamespace(is_active=True)
        return None

    session.get = session_get  # type: ignore[method-assign]

    svc = PurchaseOrderService(session)
    svc._wh_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(is_active=True))  # type: ignore[method-assign]
    svc._partner_repo.get_by_id = AsyncMock(return_value=SimpleNamespace(is_supplier=True))  # type: ignore[method-assign]
    svc._pr_repo.get_with_lines = AsyncMock(return_value=pr_header)  # type: ignore[method-assign]
    svc._pr_repo.header_has_remaining_po_capacity = AsyncMock(return_value=True)  # type: ignore[method-assign]
    svc._header_repo.sum_ordered_for_requisition_line = AsyncMock(return_value=Decimal("5"))  # type: ignore[method-assign]
    svc._header_repo.sum_line_amount_for_requisition_line = AsyncMock(return_value=Decimal("6000"))  # type: ignore[method-assign]

    data = PurchaseOrderCreate(
        partner_id=partner_id,
        order_date=date(2026, 4, 29),
        document_no=None,
        reference_no=None,
        currency_code="TRY",
        purchase_requisition_id=pr_id,
        branch_id=branch_id,
        warehouse_id=wh_id,
        lines=[
            PurchaseOrderLineCreate(
                material_id=mid,
                unit_of_measure_id=uomid,
                ordered_quantity=Decimal("5"),
                unit_price=Decimal("2000"),
                purchase_requisition_line_id=pr_line_id,
            ),
        ],
    )

    with pytest.raises(ERPException) as exc:
        await svc.create(data)

    assert exc.value.status_code == 400
    assert "referans tutar" in (exc.value.detail or "").lower() or "tutar" in (exc.value.detail or "").lower()
    session.add.assert_not_called()
