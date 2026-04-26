import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, get_tenant_uuid
from app.core.exceptions import ERPException
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import (
    SalesOrderCreate,
    SalesOrderCreateFromQuote,
    SalesOrderHeaderResponse,
    SalesOrderLineResponse,
    SalesOrderUpdate,
)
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
        exchange_rate=h.exchange_rate,
        exchange_rate_date=h.exchange_rate_date,
        quote_reference=h.quote_reference,
        quote_date=h.quote_date,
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
        hard_delete_allowed=SalesOrderService.header_hard_delete_allowed(h),
    )
    return payload.model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_sales_orders(
    skip: int = 0,
    limit: int = 100,
    status: str | None = Query(
        default=None,
        description="Virgülle ayrılmış durumlar: DRAFT,CONFIRMED,...",
    ),
    partner_id: uuid.UUID | None = None,
    order_date_from: date | None = None,
    order_date_to: date | None = None,
    document_no: str | None = None,
    currency_code: str | None = None,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    statuses: list[str] | None = None
    if status and status.strip():
        statuses = [s.strip() for s in status.split(",") if s.strip()]
    rows = await svc.list_orders(
        skip=skip,
        limit=limit,
        statuses=statuses,
        partner_id=partner_id,
        order_date_from=order_date_from,
        order_date_to=order_date_to,
        document_no=document_no,
        currency_code=currency_code,
    )
    return APIResponse(data=[_header_to_response(r) for r in rows])


@router.get("/flow-summary", response_model=APIResponse)
async def list_sales_orders_flow_summary(
    skip: int = 0,
    limit: int = 100,
    status: str | None = Query(
        default=None,
        description="Virgülle ayrılmış durumlar: DRAFT,CONFIRMED,...",
    ),
    partner_id: uuid.UUID | None = None,
    order_date_from: date | None = None,
    order_date_to: date | None = None,
    document_no: str | None = None,
    currency_code: str | None = None,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Liste ekranı: sipariş + teslimat/fatura/e-fatura akış özeti."""
    statuses: list[str] | None = None
    if status and status.strip():
        statuses = [s.strip() for s in status.split(",") if s.strip()]
    rows = await svc.list_orders_flow_summary(
        skip=skip,
        limit=limit,
        statuses=statuses,
        partner_id=partner_id,
        order_date_from=order_date_from,
        order_date_to=order_date_to,
        document_no=document_no,
        currency_code=currency_code,
    )
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/{order_id}", response_model=APIResponse)
async def get_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.get(order_id)
    if not row:
        raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
    return APIResponse(data=_header_to_response(row))


@router.post("", response_model=APIResponse)
async def create_sales_order(
    body: SalesOrderCreate,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create(body, user_id=current_user.id)
    return APIResponse(message="Satış siparişi oluşturuldu.", data=_header_to_response(row))


@router.put("/{order_id}", response_model=APIResponse)
async def update_sales_order(
    order_id: uuid.UUID,
    body: SalesOrderUpdate,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.update(order_id, body, user_id=current_user.id)
    return APIResponse(message="Satış siparişi güncellendi.", data=_header_to_response(row))


@router.post("/from-quote", response_model=APIResponse)
async def create_sales_order_from_quote(
    body: SalesOrderCreateFromQuote,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create_from_quote(body, user_id=current_user.id)
    return APIResponse(message="Tekliften satış siparişi oluşturuldu.", data=_header_to_response(row))


@router.post("/{order_id}/confirm", response_model=APIResponse)
async def confirm_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.confirm(order_id, user_id=current_user.id)
    return APIResponse(message="Sipariş onaylandı; stok rezervasyonu yapıldı.", data=_header_to_response(row))


@router.post("/{order_id}/cancel", response_model=APIResponse)
async def cancel_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.cancel_confirmed(order_id)
    return APIResponse(message="Sipariş iptal edildi; rezervasyonlar serbest bırakıldı.", data=_header_to_response(row))


@router.delete("/{order_id}", response_model=APIResponse)
async def delete_sales_order(
    order_id: uuid.UUID,
    svc: SalesOrderService = Depends(get_sales_order_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.delete_uninvoiced(order_id)
    return APIResponse(message="Satış siparişi silindi.")
