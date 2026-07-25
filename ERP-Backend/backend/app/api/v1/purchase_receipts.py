import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    get_current_user,
    get_purchase_receipt_service,
    get_tenant_session,
)
from app.api.v1.procurement_creator_display import creator_display_map
from app.core.exceptions import ERPException
from app.core.procurement_constants import PURCHASE_HEADER_RETURN_KINDS
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine as PReceiptLineRow
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.schemas.procurement import (
    PurchaseReceiptCreate,
    PurchaseReceiptHeaderResponse,
    PurchaseReceiptLineResponse,
    PurchaseReceiptLinkedOrderRef,
    PurchaseReceiptSourceRef,
    PurchaseReturnCreate,
    PurchaseReturnableSourceResponse,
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


async def _linked_source_receipt_refs(
    session: AsyncSession,
    hdr_kind: str | None,
    receipt_lines: list,
) -> list[PurchaseReceiptSourceRef]:
    """RETURN / RETURN_INV: iade satırlarındaki kaynak satır id'lerinden distinct kaynak SAF listesi."""
    kind = (hdr_kind or "").strip().upper()
    if kind not in PURCHASE_HEADER_RETURN_KINDS:
        return []
    line_ids = [
        ln.source_purchase_receipt_line_id
        for ln in receipt_lines
        if getattr(ln, "source_purchase_receipt_line_id", None) is not None
    ]
    if not line_ids:
        return []
    hid_sq = (
        select(PReceiptLineRow.header_id)
        .where(PReceiptLineRow.id.in_(line_ids))
        .distinct()
    )
    stmt = (
        select(PurchaseReceiptHeader)
        .where(PurchaseReceiptHeader.id.in_(hid_sq))
        .order_by(PurchaseReceiptHeader.created_at.asc(), PurchaseReceiptHeader.id.asc())
    )
    hdrs = (await session.execute(stmt)).scalars().unique().all()
    return [
        PurchaseReceiptSourceRef(
            id=x.id,
            document_no=x.document_no,
            purchase_invoice_document_no=x.purchase_invoice_document_no,
        )
        for x in hdrs
    ]


async def _header_to_response(
    session: AsyncSession,
    h: PurchaseReceiptHeader,
    *,
    creator_names: dict[uuid.UUID, str] | None = None,
) -> dict:
    """Satırları async güvenli yükle: başlık expire olunca `h.lines` lazy → MissingGreenlet (500)."""
    receipt_repo = PurchaseReceiptRepository(session)
    hdr = await receipt_repo.get_with_lines(h.id)
    if hdr is None:
        raise ERPException(status_code=404, detail="Mal kabul belgesi bulunamadı.")

    lines = sorted(hdr.lines, key=lambda x: x.line_no)
    src_ln_ids = [ln.source_purchase_receipt_line_id for ln in lines if ln.source_purchase_receipt_line_id is not None]
    src_line_hdr: dict[uuid.UUID, uuid.UUID] = {}
    if src_ln_ids:
        ln_hdr_stmt = select(PReceiptLineRow.id, PReceiptLineRow.header_id).where(
            PReceiptLineRow.id.in_(src_ln_ids),
        )
        for lid, hid in (await session.execute(ln_hdr_stmt)).all():
            if lid is not None and hid is not None:
                src_line_hdr[lid] = hid

    po_repo = PurchaseOrderRepository(session)

    ordered_po: list[tuple[uuid.UUID, str | None]] = []
    seen_po_ids: set[uuid.UUID] = set()
    pr_id: uuid.UUID | None = None
    pr_doc: str | None = None

    for ln in lines:
        if ln.purchase_order_line_id is None:
            continue
        po_h = await po_repo.get_header_by_line_id(ln.purchase_order_line_id)
        if po_h is None:
            continue
        if po_h.id not in seen_po_ids:
            seen_po_ids.add(po_h.id)
            ordered_po.append((po_h.id, po_h.document_no))
        if pr_id is None and po_h.purchase_requisition_id is not None:
            pr_id = po_h.purchase_requisition_id

    po_id = ordered_po[0][0] if ordered_po else None
    po_doc = ordered_po[0][1] if ordered_po else None
    linked_po_models = [PurchaseReceiptLinkedOrderRef(id=i, document_no=d) for i, d in ordered_po]
    if pr_id is not None:
        m = await _requisition_doc_map(session, [pr_id])
        pr_doc = m.get(pr_id)

    src_doc_no: str | None = None
    if hdr.source_purchase_receipt_id is not None:
        src = await session.get(PurchaseReceiptHeader, hdr.source_purchase_receipt_id)
        if src is not None:
            src_doc_no = src.document_no

    supplier_invoice_doc_kind: str | None = None
    supplier_invoice_payment_term_days: int | None = None
    supplier_invoice_due_date = None
    supplier_invoice_fx_rate = None
    if (hdr.supplier_purchase_invoice_no or "").strip():
        voucher_receipt_id = hdr.supplier_purchase_invoice_primary_receipt_id or hdr.id
        marker = f"AUTO_SUPPLIER_PURCHASE_INVOICE:{voucher_receipt_id}"
        voucher_stmt = (
            select(VoucherEntryHeader)
            .where(
                VoucherEntryHeader.voucher_type.in_(
                    ["SUPPLIER_PURCHASE_INVOICE", "PARTNER_CREDIT"],
                ),
                VoucherEntryHeader.status != "CANCELLED",
                (
                    (VoucherEntryHeader.linked_purchase_receipt_id == voucher_receipt_id)
                    | (VoucherEntryHeader.header_text == marker)
                ),
            )
            .order_by(VoucherEntryHeader.created_at.desc())
            .limit(1)
        )
        voucher = (await session.execute(voucher_stmt)).scalar_one_or_none()
        if voucher is not None:
            supplier_invoice_doc_kind = voucher.supplier_invoice_doc_kind
            supplier_invoice_payment_term_days = voucher.payment_term_days
            supplier_invoice_due_date = voucher.due_date
            supplier_invoice_fx_rate = voucher.fx_rate

    linked_sources = await _linked_source_receipt_refs(session, hdr.kind, lines)

    names = creator_names
    if names is None:
        names = await creator_display_map(session, [hdr.created_by])
    created_by_name = names.get(hdr.created_by) if hdr.created_by else None

    payload = PurchaseReceiptHeaderResponse(
        id=hdr.id,
        partner_id=hdr.partner_id,
        receipt_date=hdr.receipt_date,
        document_no=hdr.document_no,
        reference_no=hdr.reference_no,
        supplier_purchase_invoice_no=hdr.supplier_purchase_invoice_no,
        supplier_invoice_date=hdr.supplier_invoice_date,
        supplier_invoice_doc_kind=supplier_invoice_doc_kind,
        supplier_invoice_payment_term_days=supplier_invoice_payment_term_days,
        supplier_invoice_due_date=supplier_invoice_due_date,
        supplier_invoice_fx_rate=supplier_invoice_fx_rate,
        purchase_invoice_document_no=hdr.purchase_invoice_document_no,
        supplier_purchase_invoice_group_id=hdr.supplier_purchase_invoice_group_id,
        supplier_purchase_invoice_primary_receipt_id=hdr.supplier_purchase_invoice_primary_receipt_id,
        status=hdr.status,
        currency_code=hdr.currency_code,
        created_by=hdr.created_by,
        created_by_name=created_by_name,
        posted_at=hdr.posted_at,
        created_at=hdr.created_at,
        updated_at=hdr.updated_at,
        lines=[
            PurchaseReceiptLineResponse.model_validate(x).model_copy(
                update={
                    "source_purchase_receipt_header_id": src_line_hdr.get(x.source_purchase_receipt_line_id)
                    if x.source_purchase_receipt_line_id is not None
                    else None,
                },
            )
            for x in lines
        ],
        purchase_order_id=po_id,
        purchase_order_document_no=po_doc,
        linked_purchase_orders=linked_po_models,
        purchase_requisition_id=pr_id,
        purchase_requisition_document_no=pr_doc,
        kind=(hdr.kind or "STANDARD"),
        source_purchase_receipt_id=hdr.source_purchase_receipt_id,
        source_purchase_receipt_document_no=src_doc_no,
        linked_source_receipts=linked_sources,
    )
    return payload.model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_purchase_receipts(
    skip: int = 0,
    limit: int = 100,
    partner_id: uuid.UUID | None = None,
    status: str | None = None,
    has_supplier_purchase_invoice: bool | None = None,
    kind: str | None = None,
    source_purchase_receipt_id: uuid.UUID | None = None,
    year: int | None = Query(None, ge=2000, le=2100, description="Mal kabul tarihi yılı"),
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    receipt_repo = PurchaseReceiptRepository(session)
    rows = await service.list_recent(
        skip=skip,
        limit=limit,
        partner_id=partner_id,
        status=status,
        has_supplier_purchase_invoice=has_supplier_purchase_invoice,
        kind=kind,
        source_purchase_receipt_id=source_purchase_receipt_id,
        year=year,
    )
    # Sayfalama için filtreye uyan TOPLAM — istemci "sayfa 3/40" diyebilsin ve
    # sessizce ilk N kaydı gösterip gerisini yutmasın.
    total = await receipt_repo.count_recent(
        partner_id=partner_id,
        status=status,
        has_supplier_purchase_invoice=has_supplier_purchase_invoice,
        kind=kind,
        source_purchase_receipt_id=source_purchase_receipt_id,
        year=year,
    )
    creator_names = await creator_display_map(session, (r.created_by for r in rows))
    out: list[dict] = []
    for r in rows:
        # `list_recent` satırları selectinload ile getirir; eskiden burada her satır
        # için ayrıca get_with_lines() çağrılıyordu (N+1). Numara ataması `r`'yi
        # yerinde günceller, yeniden çekmeye gerek yok.
        await service.ensure_header_document_numbers(r)
        out.append(await _header_to_response(session, r, creator_names=creator_names))
    return APIResponse(data={"items": out, "total": total, "skip": skip, "limit": limit})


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


# --------------------------------------------------------------------------
# Satınalma iade faturası — kind=RETURN_INV (yeni; SAFI + 122, ayrı MIA yok).
# kind=RETURN (eski MIA+SAFI) silme/liste uyumluluğu korunur.
# --------------------------------------------------------------------------


@router.get("/returnable/{source_receipt_id}", response_model=APIResponse)
async def get_returnable_source(
    source_receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """İade ekranı için: kaynak SAF + her satırın kalan iade tavanı (cap)."""
    payload = await service.returnable_source(source_receipt_id)
    return APIResponse(data=payload.model_dump(mode="json"))


@router.post("/returns", response_model=APIResponse)
async def create_purchase_return(
    body: PurchaseReturnCreate,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Tek atışta RETURN_INV başlığı + 122 stok çıkışı + tedarikçi iade fişi + SAFI (ayrı MIA belge no yok)."""
    row = await service.create_and_post_return(body, user_id=current_user.id)
    return APIResponse(
        message="Satınalma iade faturası oluşturuldu; stok 122 ve cari fişi işlendi.",
        data=await _header_to_response(session, row),
    )


@router.delete("/returns/{return_receipt_id}", response_model=APIResponse)
async def delete_purchase_return(
    return_receipt_id: uuid.UUID,
    service: PurchaseReceiptService = Depends(get_purchase_receipt_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """İade belgesi: voucher iptal+sil → 122 hareketleri 123 ile geri al → MAP yenile → header sil."""
    await service.delete_return(return_receipt_id, user_id=current_user.id)
    return APIResponse(
        message="İade belgesi geri alındı; stok ve cari fişi düzenlendi.",
        data=None,
    )
