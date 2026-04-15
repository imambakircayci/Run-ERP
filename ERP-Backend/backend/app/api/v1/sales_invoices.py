from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, get_tenant_uuid, require_permission
from app.core.permissions import SALES_INVOICE_POST
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import SalesInvoiceCreate, SalesInvoiceHeaderResponse, SalesInvoiceLineResponse
from app.services.sales_invoice_service import SalesInvoiceService

router = APIRouter()


def get_sales_invoice_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesInvoiceService:
    return SalesInvoiceService(session, tenant_id=get_tenant_uuid(request))


def _invoice_to_response(h: SalesInvoiceHeader) -> dict:
    lines = sorted(h.lines, key=lambda x: x.created_at)
    payload = SalesInvoiceHeaderResponse(
        id=h.id,
        sales_order_id=h.sales_order_id,
        sales_delivery_id=h.sales_delivery_id,
        invoice_date=h.invoice_date,
        document_no=h.document_no,
        status=h.status,
        note=h.note,
        ship_to_address_snapshot=h.ship_to_address_snapshot,
        billing_address_snapshot=h.billing_address_snapshot,
        warehouse_id=h.warehouse_id,
        created_by=h.created_by,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[SalesInvoiceLineResponse.model_validate(x) for x in lines],
    )
    return payload.model_dump(mode="json")


@router.post("", response_model=APIResponse)
async def post_sales_invoice(
    body: SalesInvoiceCreate,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(require_permission(SALES_INVOICE_POST)),
) -> APIResponse:
    row = await svc.create_and_post(body, user_id=current_user.id)
    stmt = (
        select(SalesInvoiceHeader)
        .where(SalesInvoiceHeader.id == row.id)
        .options(selectinload(SalesInvoiceHeader.lines))
    )
    r = await session.execute(stmt)
    loaded = r.scalar_one()
    return APIResponse(message="Satış faturası kaydedildi.", data=_invoice_to_response(loaded))
