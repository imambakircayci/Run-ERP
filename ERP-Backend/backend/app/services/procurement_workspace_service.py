"""Satınalma modülü özet KPI — UI kurumsal paneli için."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.procurement_constants import PR_STATUS_APPROVED, PR_STATUS_DRAFT, PR_STATUS_SUBMITTED
from app.repositories.purchase_order_repository import PurchaseOrderRepository
from app.repositories.purchase_receipt_repository import PurchaseReceiptRepository
from app.repositories.purchase_requisition_repository import PurchaseRequisitionRepository


class ProcurementWorkspaceService:
    def __init__(self, session: AsyncSession) -> None:
        self._req = PurchaseRequisitionRepository(session)
        self._po = PurchaseOrderRepository(session)
        self._rec = PurchaseReceiptRepository(session)

    async def summary(self) -> dict[str, int]:
        return {
            "purchase_requisitions_total": await self._req.count_all(status=None, search=None),
            "purchase_requisitions_draft": await self._req.count_by_status(PR_STATUS_DRAFT),
            "purchase_requisitions_submitted": await self._req.count_by_status(PR_STATUS_SUBMITTED),
            "purchase_requisitions_approved": await self._req.count_by_status(PR_STATUS_APPROVED),
            "purchase_orders_open_pipeline": await self._po.count_open_pipeline(),
            "purchase_receipts_posted": await self._rec.count_by_status("posted"),
        }
