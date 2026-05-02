import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    get_purchase_receipt_service,
    get_tenant_session,
)
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.schemas.procurement import (
    PurchaseReceiptCreate,
    PurchaseReceiptHeaderResponse,
    PurchaseReceiptLineResponse,
    RegisterSupplierPurchaseInvoice,
)
from app.repositories.purchase_order_repository import PurchaseOrderRepository
from app.repositories.purchase_receipt_repository import PurchaseReceiptRepository
from app.services.purchase_receipt_service import PurchaseReceiptService
from app.services.purchase_requisition_service import PurchaseRequisitionService

router = APIRouter()


async def _requisition_doc_map(
    session: AsyncSession, pr_ids: list[uuid.UUID | None]
) -> dict[uuid.UUID, str | None]:
    """`purchase_orders` modülüyle aynı mantık; döngüsel import olmaması için yerel."""
    ids = {i for i in pr_ids if i is not None}
    if not ids:
        return {}
    pr_svc = PurchaseRequisitionService(session)
    for pr_id in ids:
        h = await session.get(PurchaseRequisitionHeader, pr_id)
        if h is not None:
            await pr_svc.ensure_header_document_number(h)
    stmt = select(PurchaseRequisitionHeader.id, PurchaseRequisitionHeader.document_no).where(
        PurchaseRequisitionHeader.id.in_(ids),
    )
    result = await session.execute(stmt)
    return {r[0]: (r[1] or None) for r in result.all()}


async def _header_to_response(session: AsyncSession, h: PurchaseReceiptHeader) -> dict:
    lines = sorted(h.lines, key=lambda x: x.line_no)
    po_id: uuid.UUID | None = None
    po_doc: str | None = None
    pr_id: uuid.UUID | None = None
    pr_doc: str | None = None
    for ln in lines:
        if ln.purchase_order_line_id is not None:
            po_repo = PurchaseOrderRepository(session)
            po_h = await po_repo.get_header_by_line_id(ln.purchase_order_line_id)
            if po_h is not None:
                po_id = po_h.id
                po_doc = po_h.document_no
                pr_id = po_h.purchase_requisition_id
                if pr_id is not None:
                    m = await _requisition_doc_map(session, [pr_id])
                    pr_doc = m.get(pr_id)
            break
    payload = PurchaseReceiptHeaderResponse(
        id=h.id,
        partner_id=h.partner_id,
        receipt_date=h.receipt_date,
        document_no=h.document_no,
        reference_no=h.reference_no,
        supplier_purchase_invoice_no=h.supplier_purchase_invoice_no,
        purchase_invoice_document_no=h.purchase_invoice_document_no,
        status=h.status,
        currency_code=h.currency_code,
        warehouse_id=h.warehouse_id,
        created_by=h.created_by,
        posted_at=h.posted_at,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[PurchaseReceiptLineResponse.model_validate(x) for x in lines],
        purchase_order_id=po_id,
        purchase_order_document_no=po_doc,
        purchase_requisition_id=pr_id,
        purchase_requisition_document_no=pr_doc,
    )
    return payload.model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_purchase_receipts(
    skip: int = 0,
    limit: int = 100,
    partner_id: uuid.UUID | None = None,
    status: str | None = None,
    has_supplier_purchase_invoice: bool | None = None,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_recent(
        skip=skip,
        limit=limit,
        partner_id=partner_id,
        status=status,
        has_supplier_purchase_invoice=has_supplier_purchase_invoice,
    )
    receipt_repo = PurchaseReceiptRepository(session)
    out: list[dict] = []
    for r in rows:
        rid = r.id
        await service.ensure_header_document_numbers(r)
        fresh = await receipt_repo.get_with_lines(rid)
        if fresh is not None:
            out.append(await _header_to_response(session, fresh))
    return APIResponse(data=out)


@router.post(
    "/{receipt_id}/supplier-purchase-invoice",
    response_model=APIResponse,
)
async def register_supplier_purchase_invoice(
    receipt_id: uuid.UUID,
    body: RegisterSupplierPurchaseInvoice,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Kesinleşmiş mal kabul: tedarikçi fatura no + tedarikçi cari PARTNER_CREDIT fişi (satış faturasındaki simetri)."""
    row = await service.register_supplier_purchase_invoice(
        receipt_id,
        body,
        user_id=current_user.id,
    )
    return APIResponse(
        message="Tedarikçi faturası kaydedildi; cari fişi oluşturuldu.",
        data=await _header_to_response(session, row),
    )


@router.get("/{receipt_id}", response_model=APIResponse)
async def get_purchase_receipt(
    receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.get(receipt_id)
    if not row:
        raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
    return APIResponse(data=await _header_to_response(session, row))


@router.post("", response_model=APIResponse)
async def create_purchase_receipt(
    body: PurchaseReceiptCreate,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.create_draft(body, user_id=current_user.id)
    return APIResponse(
        message="Mal kabul taslağı oluşturuldu.",
        data=await _header_to_response(session, row),
    )


@router.post("/direct-post", response_model=APIResponse)
async def create_and_post_purchase_receipt(
    body: PurchaseReceiptCreate,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.create_and_post(body, user_id=current_user.id)
    return APIResponse(
        message="Mal kabul post edildi; stok 101 ve değerleme güncellendi.",
        data=await _header_to_response(session, row),
    )


@router.post("/{receipt_id}/post", response_model=APIResponse)
async def post_purchase_receipt(
    receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.post(receipt_id, user_id=current_user.id)
    return APIResponse(
        message="Mal kabul post edildi; stok 101 ve değerleme güncellendi.",
        data=await _header_to_response(session, row),
    )


@router.delete(
    "/{receipt_id}/supplier-purchase-invoice",
    response_model=APIResponse,
)
async def delete_supplier_purchase_invoice_route(
    receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.delete_supplier_purchase_invoice(receipt_id)
    return APIResponse(
        message="Tedarikçi faturası ve cari fişi kaldırıldı.",
        data=await _header_to_response(session, row),
    )


@router.delete("/{receipt_id}", response_model=APIResponse)
async def delete_purchase_receipt(
    receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.get(receipt_id)
    if not row:
        raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")
    st = (row.status or "").lower()
    if st == "draft":
        await service.delete_draft(receipt_id)
        return APIResponse(message="Mal kabul taslağı silindi.", data=None)
    if st == "posted":
        await service.delete_posted(receipt_id, user_id=current_user.id)
        return APIResponse(
            message="Mal kabul iptal edildi; stok 102, sipariş ve fiyat geçmişi güncellendi.",
            data=None,
        )
    raise ERPException(
        status_code=409,
        detail="Bu durumdaki mal kabul belgesi bu uçtan silinemez.",
    )
