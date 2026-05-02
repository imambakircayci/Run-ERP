"""GET return-credit-context: credited toplamları ve open_credit_qty."""

from __future__ import annotations

import uuid
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.sales_invoice_service import SalesInvoiceService


@pytest.mark.asyncio
async def test_credited_qty_by_return_order_for_source_invoice_sums_lines() -> None:
    session = MagicMock()
    line_id = uuid.uuid4()
    ret_oid = uuid.uuid4()
    src_inv = uuid.uuid4()

    async def fake_execute(_stmt):  # noqa: ANN001
        r = MagicMock()
        r.all = lambda: [(line_id, Decimal("2.25"))]
        return r

    session.execute = fake_execute
    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    out = await svc.credited_qty_by_return_order_for_source_invoice(
        return_order_id=ret_oid,
        source_invoice_id=src_inv,
    )
    assert out[line_id] == Decimal("2.25")


@pytest.mark.asyncio
async def test_credited_qty_excludes_credit_header_when_requested() -> None:
    session = MagicMock()

    async def fake_execute(_stmt):  # noqa: ANN001
        r = MagicMock()
        r.all = lambda: []
        return r

    session.execute = fake_execute
    svc = SalesInvoiceService(session, tenant_id=uuid.uuid4())
    await svc.credited_qty_by_return_order_for_source_invoice(
        return_order_id=uuid.uuid4(),
        source_invoice_id=uuid.uuid4(),
        exclude_credit_header_id=uuid.uuid4(),
    )
