import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, get_tenant_uuid, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import SALES_ORDER_VIEW, SALES_ORDER_WRITE
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import SalesOrderCreate, SalesOrderHeaderResponse, SalesOrderLineResponse
from app.services.sales_order_service import SalesOrderService

router = APIRouter()


def get_sales_order_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesOrderService:
    return SalesOrderService(session, tenant_id=get_tenant_uuid(request))


def _header_to_response(h: SalesOrderHeader) -> dict:
    lines = sorted(h.lines, key=lambda x: x.line_no)
    payload = SalesOrderHeaderResponse(
        id=h.id,
        partner_id=h.partner_id,
        order_date=h.order_date,
        due_date=h.due_date,
        document_no=h.document_no,
        reference_no=h.reference_no,
        status=h.status,
        currency_code=h.currency_code,
        delivery_note_policy=h.delivery_note_policy,
        warehouse_id=h.warehouse_id,
        header_discount_type=h.header_discount_type,
        header_discount_value=h.header_discount_value,
        show_package_components_on_order_screen=h.show_package_components_on_order_screen,
        show_package_components_on_order_output=h.show_package_components_on_order_output,
        show_package_components_on_invoice=h.show_package_components_on_invoice,
        allow_package_component_price_edit=h.allow_package_component_price_edit,
        allow_cumulative_package_price_edit=h.allow_cumulative_package_price_edit,
        notes=h.notes,
        created_by=h.created_by,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[SalesOrderLineResponse.model_validate(x) for x in lines],
    )
    return payload.model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_sales_orders(
    skip: int = 0,
    limit: int = 100,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(require_permission(SALES_ORDER_VIEW)),
) -> APIResponse:
    rows = await svc.list_recent(skip=skip, limit=limit)
    return APIResponse(data=[_header_to_response(r) for r in rows])


@router.get("/{order_id}", response_model=APIResponse)
async def get_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(require_permission(SALES_ORDER_VIEW)),
) -> APIResponse:
    row = await svc.get(order_id)
    if not row:
        raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
    return APIResponse(data=_header_to_response(row))


@router.post("", response_model=APIResponse)
async def create_sales_order(
    body: SalesOrderCreate,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(require_permission(SALES_ORDER_WRITE)),
) -> APIResponse:
    row = await svc.create(body, user_id=current_user.id)
    return APIResponse(message="Satış siparişi oluşturuldu.", data=_header_to_response(row))


@router.post("/{order_id}/confirm", response_model=APIResponse)
async def confirm_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(require_permission(SALES_ORDER_WRITE)),
) -> APIResponse:
    row = await svc.confirm(order_id, user_id=current_user.id)
    return APIResponse(message="Sipariş onaylandı; stok rezervasyonu yapıldı.", data=_header_to_response(row))


@router.post("/{order_id}/cancel", response_model=APIResponse)
async def cancel_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(require_permission(SALES_ORDER_WRITE)),
) -> APIResponse:
    row = await svc.cancel_confirmed(order_id)
    return APIResponse(message="Sipariş iptal edildi; rezervasyonlar serbest bırakıldı.", data=_header_to_response(row))
