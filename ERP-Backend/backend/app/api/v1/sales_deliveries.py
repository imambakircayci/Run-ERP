from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, get_tenant_uuid, require_permission
from app.core.permissions import SALES_DELIVERY_POST
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import SalesDeliveryCreate, SalesDeliveryHeaderResponse, SalesDeliveryLineResponse
from app.services.sales_delivery_service import SalesDeliveryService

router = APIRouter()


def get_sales_delivery_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesDeliveryService:
    return SalesDeliveryService(session, tenant_id=get_tenant_uuid(request))


def _delivery_to_response(h: SalesDeliveryHeader) -> dict:
    lines = sorted(h.lines, key=lambda x: x.created_at)
    payload = SalesDeliveryHeaderResponse(
        id=h.id,
        sales_order_id=h.sales_order_id,
        delivery_date=h.delivery_date,
        document_no=h.document_no,
        status=h.status,
        note=h.note,
        ship_to_address_snapshot=h.ship_to_address_snapshot,
        warehouse_id=h.warehouse_id,
        created_by=h.created_by,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[SalesDeliveryLineResponse.model_validate(x) for x in lines],
    )
    return payload.model_dump(mode="json")


@router.post("", response_model=APIResponse)
async def post_sales_delivery(
    body: SalesDeliveryCreate,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesDeliveryService = Depends(get_sales_delivery_service),
    current_user: User = Depends(require_permission(SALES_DELIVERY_POST)),
) -> APIResponse:
    row = await svc.create_and_post(body, user_id=current_user.id)
    stmt = (
        select(SalesDeliveryHeader)
        .where(SalesDeliveryHeader.id == row.id)
        .options(selectinload(SalesDeliveryHeader.lines))
    )
    r = await session.execute(stmt)
    loaded = r.scalar_one()
    return APIResponse(message="Teslimat kaydedildi ve stok çıkışı yapıldı.", data=_delivery_to_response(loaded))
