"""returnable_amount_local_for_standard_posted_ids — boş girdi güvenli çıktı."""

from __future__ import annotations

import uuid
from unittest.mock import MagicMock

import pytest

from app.services.sales_invoice_service import SalesInvoiceService


@pytest.mark.asyncio
async def test_returnable_amount_local_empty_invoice_ids() -> None:
    session = MagicMock()
    tenant_id = uuid.uuid4()
    svc = SalesInvoiceService(session, tenant_id=tenant_id)
    out = await svc.returnable_amount_local_for_standard_posted_ids([])
    assert out == {}
