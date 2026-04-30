import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.core.exceptions import ERPException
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


def _header_to_response(
    h: PurchaseOrderHeader,
    *,
    has_purchase_receipt: bool = False,
    has_posted_purchase_receipt: bool = False,
    has_supplier_purchase_invoice: bool = False,
) -> dict:
    lines = sorted(h.lines, key=lambda x: x.line_no)
    payload = PurchaseOrderHeaderResponse(
        id=h.id,
        partner_id=h.partner_id,
        order_date=h.order_date,
        document_no=h.document_no,
        reference_no=h.reference_no,
        purchase_requisition_id=h.purchase_requisition_id,
        branch_id=h.branch_id,
        warehouse_id=h.warehouse_id,
        status=h.status,
        currency_code=h.currency_code,
        created_by=h.created_by,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[PurchaseOrderLineResponse.model_validate(x) for x in lines],
        has_purchase_receipt=has_purchase_receipt,
        has_posted_purchase_receipt=has_posted_purchase_receipt,
        has_supplier_purchase_invoice=has_supplier_purchase_invoice,
    )
    return payload.model_dump(mode="json")


async def _header_to_response_with_receipt_flags(
    service: PurchaseOrderService,
    row: PurchaseOrderHeader,
) -> dict:
    header_ids = [row.id]
    linked = await service.header_ids_with_purchase_receipt_links(header_ids)
    posted = await service.header_ids_with_posted_purchase_receipt_links(header_ids)
    invoiced = await service.header_ids_with_supplier_purchase_invoice_for_po(header_ids)
    return _header_to_response(
        row,
        has_purchase_receipt=(row.id in linked),
        has_posted_purchase_receipt=(row.id in posted),
        has_supplier_purchase_invoice=(row.id in invoiced),
    )


@router.get("", response_model=APIResponse)
async def list_purchase_orders(
    skip: int = 0,
    limit: int = 100,
    purchase_requisition_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    service = PurchaseOrderService(session)
    rows = await service.list_recent(
        skip=skip,
        limit=limit,
        purchase_requisition_id=purchase_requisition_id,
    )
    header_ids = [r.id for r in rows]
    linked = await service.header_ids_with_purchase_receipt_links(header_ids)
    posted = await service.header_ids_with_posted_purchase_receipt_links(header_ids)
    invoiced = await service.header_ids_with_supplier_purchase_invoice_for_po(header_ids)
    return APIResponse(
        data=[
            _header_to_response(
                r,
                has_purchase_receipt=(r.id in linked),
                has_posted_purchase_receipt=(r.id in posted),
                has_supplier_purchase_invoice=(r.id in invoiced),
            )
            for r in rows
        ],
    )


@router.get("/lookup/by-line/{line_id}", response_model=APIResponse)
async def get_purchase_order_by_line(
    line_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Sipariş satırı UUID → başlık ve satırlar (mal kabul `pol=` doğrulaması)."""
    service = PurchaseOrderService(session)
    row = await service.get_by_line_id(line_id)
    if not row:
        raise ERPException(status_code=404, detail="Bu sipariş satırı bulunamadı.")
    return APIResponse(data=await _header_to_response_with_receipt_flags(service, row))


@router.get("/{order_id}", response_model=APIResponse)
async def get_purchase_order(
    order_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    service = PurchaseOrderService(session)
    row = await service.get(order_id)
    if not row:
        raise ERPException(status_code=404, detail="Satınalma siparişi bulunamadı.")
    return APIResponse(data=await _header_to_response_with_receipt_flags(service, row))


@router.post("", response_model=APIResponse)
async def create_purchase_order(
    body: PurchaseOrderCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    service = PurchaseOrderService(session)
    row = await service.create(body, user_id=current_user.id)
    return APIResponse(
        message="Satınalma siparişi oluşturuldu.",
        data=_header_to_response(row),
    )


@router.delete("/{order_id}", response_model=APIResponse)
async def delete_purchase_order(
    order_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    await PurchaseOrderService(session).delete_open(order_id)
    return APIResponse(message="Satınalma siparişi silindi.")
