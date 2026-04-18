import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_purchase_receipt_service,
    get_tenant_session,
    require_all_permissions,
    require_permission,
)
from app.core.exceptions import ERPException
from app.core.permissions import (
    PROCUREMENT_RECEIPT_CREATE,
    PROCUREMENT_RECEIPT_POST,
    PROCUREMENT_RECEIPT_VIEW,
)
from app.models.user import User
from app.schemas.common import APIResponse
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.schemas.procurement import (
    PurchaseReceiptCreate,
    PurchaseReceiptHeaderResponse,
    PurchaseReceiptLineResponse,
)
from app.services.purchase_receipt_service import PurchaseReceiptService

router = APIRouter()


def _header_to_response(h: PurchaseReceiptHeader) -> dict:
    lines = sorted(h.lines, key=lambda x: x.line_no)
    payload = PurchaseReceiptHeaderResponse(
        id=h.id,
        partner_id=h.partner_id,
        receipt_date=h.receipt_date,
        document_no=h.document_no,
        reference_no=h.reference_no,
        status=h.status,
        currency_code=h.currency_code,
        warehouse_id=h.warehouse_id,
        created_by=h.created_by,
        posted_at=h.posted_at,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[PurchaseReceiptLineResponse.model_validate(x) for x in lines],
    )
    return payload.model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_purchase_receipts(
    skip: int = 0,
    limit: int = 100,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    _user: User = Depends(require_permission(PROCUREMENT_RECEIPT_VIEW)),
) -> APIResponse:
    rows = await service.list_recent(skip=skip, limit=limit)
    return APIResponse(data=[_header_to_response(r) for r in rows])


@router.get("/{receipt_id}", response_model=APIResponse)
async def get_purchase_receipt(
    receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    _user: User = Depends(require_permission(PROCUREMENT_RECEIPT_VIEW)),
) -> APIResponse:
    row = await service.get(receipt_id)
    if not row:
        raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
    return APIResponse(data=_header_to_response(row))


@router.post("", response_model=APIResponse)
async def create_purchase_receipt(
    body: PurchaseReceiptCreate,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    current_user: User = Depends(require_permission(PROCUREMENT_RECEIPT_CREATE)),
) -> APIResponse:
    row = await service.create_draft(body, user_id=current_user.id)
    return APIResponse(
        message="Mal kabul taslağı oluşturuldu.",
        data=_header_to_response(row),
    )


@router.post("/direct-post", response_model=APIResponse)
async def create_and_post_purchase_receipt(
    body: PurchaseReceiptCreate,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    current_user: User = Depends(
        require_all_permissions(PROCUREMENT_RECEIPT_CREATE, PROCUREMENT_RECEIPT_POST),
    ),
) -> APIResponse:
    row = await service.create_and_post(body, user_id=current_user.id)
    return APIResponse(
        message="Mal kabul stoka işlendi; 101 hareketi ve MAP güncellendi.",
        data=_header_to_response(row),
    )


@router.post("/{receipt_id}/post", response_model=APIResponse)
async def post_purchase_receipt(
    receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    current_user: User = Depends(require_permission(PROCUREMENT_RECEIPT_POST)),
) -> APIResponse:
    row = await service.post(receipt_id, user_id=current_user.id)
    return APIResponse(
        message="Mal kabul post edildi; stok 101 ve değerleme güncellendi.",
        data=_header_to_response(row),
    )
