"""Satış rapor API'leri."""

import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, get_tenant_uuid
from app.models.user import User
from app.schemas.common import APIResponse
from app.services.sales_document_flow_report_service import SalesDocumentFlowReportService

router = APIRouter()


def _get_sales_document_flow_report_svc(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesDocumentFlowReportService:
    return SalesDocumentFlowReportService(session, tenant_id=get_tenant_uuid(request))


@router.get("/document-flow", response_model=APIResponse)
async def list_sales_document_flow_report(
    skip: int = 0,
    limit: int = Query(default=50, ge=1, le=300),
    status: str | None = Query(
        default=None,
        description="Virgülle ayrılmış sipariş durumları.",
    ),
    partner_id: uuid.UUID | None = None,
    order_date_from: date | None = None,
    order_date_to: date | None = None,
    document_no: str | None = None,
    currency_code: str | None = None,
    material_id: uuid.UUID | None = None,
    delivery_date_from: date | None = None,
    delivery_date_to: date | None = None,
    invoice_date_from: date | None = None,
    invoice_date_to: date | None = None,
    order_kind_scope: Literal["normal_only", "returns_only", "all"] = Query(
        default="normal_only",
        description="normal_only | returns_only | all",
    ),
    include_draft_documents: bool = Query(
        default=False,
        description="Taslak teslim/fatura/iade miktarları belge dökümüne dahil",
    ),
    svc: SalesDocumentFlowReportService = Depends(_get_sales_document_flow_report_svc),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    statuses: list[str] | None = None
    if status and status.strip():
        statuses = [s.strip() for s in status.split(",") if s.strip()]
    payload = await svc.list_document_flow_report(
        skip=skip,
        limit=limit,
        statuses=statuses,
        partner_id=partner_id,
        order_date_from=order_date_from,
        order_date_to=order_date_to,
        document_no=document_no,
        currency_code=currency_code,
        order_kind_scope=order_kind_scope,
        material_id=material_id,
        delivery_date_from=delivery_date_from,
        delivery_date_to=delivery_date_to,
        invoice_date_from=invoice_date_from,
        invoice_date_to=invoice_date_to,
        include_draft_documents=include_draft_documents,
    )
    return APIResponse(data=payload.model_dump(mode="json"))
