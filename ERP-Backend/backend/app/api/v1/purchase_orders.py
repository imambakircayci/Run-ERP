import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import PROCUREMENT_ORDER_CREATE, PROCUREMENT_ORDER_VIEW
from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.procurement import (
    PurchaseOrderCreate,
    PurchaseOrderHeaderResponse,
    PurchaseOrderLineResponse,
)
from app.services.purchase_order_service import PurchaseOrderService

router = APIRouter()


def _header_to_response(h: PurchaseOrderHeader) -> dict:
    lines = sorted(h.lines, key=lambda x: x.line_no)
    payload = PurchaseOrderHeaderResponse(
        id=h.id,
        partner_id=h.partner_id,
        order_date=h.order_date,
        document_no=h.document_no,
        reference_no=h.reference_no,
        status=h.status,
        currency_code=h.currency_code,
        created_by=h.created_by,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[PurchaseOrderLineResponse.model_validate(x) for x in lines],
    )
    return payload.model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_purchase_orders(
    skip: int = 0,
    limit: int = 100,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(PROCUREMENT_ORDER_VIEW)),
) -> APIResponse:
    service = PurchaseOrderService(session)
    rows = await service.list_recent(skip=skip, limit=limit)
    return APIResponse(data=[_header_to_response(r) for r in rows])


@router.get("/{order_id}", response_model=APIResponse)
async def get_purchase_order(
    order_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(PROCUREMENT_ORDER_VIEW)),
) -> APIResponse:
    service = PurchaseOrderService(session)
    row = await service.get(order_id)
    if not row:
        raise ERPException(status_code=404, detail="Satınalma siparişi bulunamadı.")
    return APIResponse(data=_header_to_response(row))


@router.post("", response_model=APIResponse)
async def create_purchase_order(
    body: PurchaseOrderCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(PROCUREMENT_ORDER_CREATE)),
) -> APIResponse:
    service = PurchaseOrderService(session)
    row = await service.create(body, user_id=current_user.id)
    return APIResponse(
        message="Satınalma siparişi oluşturuldu.",
        data=_header_to_response(row),
    )
