import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, get_tenant_uuid
from app.core.exceptions import ERPException
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import SalesDeliveryCreate, SalesDeliveryHeaderResponse, SalesDeliveryLineResponse, SalesDeliveryPatch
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
        reference_no=h.reference_no,
        status=h.status,
        note=h.note,
        ship_to_address_snapshot=h.ship_to_address_snapshot,
        transport_method=h.transport_method,
        driver_name=h.driver_name,
        driver_phone=h.driver_phone,
        vehicle_plate=h.vehicle_plate,
        vehicle_type=h.vehicle_type,
        package_count=h.package_count,
        gross_weight_kg=h.gross_weight_kg,
        volume_m3=h.volume_m3,
        estimated_arrival_at=h.estimated_arrival_at,
        warehouse_id=h.warehouse_id,
        created_by=h.created_by,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[SalesDeliveryLineResponse.model_validate(x) for x in lines],
    )
    return payload.model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_sales_deliveries(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    sales_order_id: uuid.UUID | None = None,
    partner_id: uuid.UUID | None = None,
    delivery_date_from: date | None = None,
    delivery_date_to: date | None = None,
    document_no: str | None = None,
    reference_no: str | None = Query(None, description="İrsaliye referansı (içerir)"),
    order_document_no: str | None = Query(None, description="Sipariş belge no (içerir)"),
    transport_method: str | None = Query(None, description="Taşıma şekli kodu"),
    sales_order_kind: str | None = Query(None, description="NORMAL veya RETURN"),
    status: str | None = None,
    svc: SalesDeliveryService = Depends(get_sales_delivery_service),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await svc.list_deliveries(
        skip=skip,
        limit=limit,
        sales_order_id=sales_order_id,
        partner_id=partner_id,
        delivery_date_from=delivery_date_from,
        delivery_date_to=delivery_date_to,
        document_no=document_no,
        reference_no=reference_no,
        order_document_no=order_document_no,
        transport_method=transport_method,
        sales_order_kind=sales_order_kind,
        status=status,
    )
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/{delivery_id}", response_model=APIResponse)
async def get_sales_delivery(
    delivery_id: uuid.UUID,
    svc: SalesDeliveryService = Depends(get_sales_delivery_service),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.get_delivery_detail(delivery_id)
    if not row:
        raise ERPException(status_code=404, detail="Teslimat bulunamadı.")
    return APIResponse(data=row.model_dump(mode="json"))


@router.patch("/{delivery_id}", response_model=APIResponse)
async def patch_sales_delivery(
    delivery_id: uuid.UUID,
    body: SalesDeliveryPatch,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesDeliveryService = Depends(get_sales_delivery_service),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.patch_delivery(delivery_id, body, user_id=_current_user.id)
    stmt = (
        select(SalesDeliveryHeader)
        .where(SalesDeliveryHeader.id == delivery_id)
        .options(selectinload(SalesDeliveryHeader.lines))
    )
    r = await session.execute(stmt)
    loaded = r.scalar_one()
    return APIResponse(
        message="Teslimat güncellendi.",
        data=_delivery_to_response(loaded),
    )


@router.delete("/{delivery_id}", response_model=APIResponse)
async def delete_sales_delivery(
    delivery_id: uuid.UUID,
    svc: SalesDeliveryService = Depends(get_sales_delivery_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.delete_posted_delivery(delivery_id, user_id=current_user.id)
    return APIResponse(message="Teslimat silindi; stok çıkışı ve sipariş teslim miktarları geri alındı.")


@router.post("", response_model=APIResponse)
async def post_sales_delivery(
    body: SalesDeliveryCreate,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesDeliveryService = Depends(get_sales_delivery_service),
    current_user: User = Depends(get_current_user),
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
