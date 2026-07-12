import uuid
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.exc import MissingGreenlet
from sqlalchemy.orm import selectinload, aliased
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, get_tenant_uuid
from app.core.exceptions import ERPException
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_invoice_delivery_link import SalesInvoiceDeliveryLink
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import (
    SalesCreditNoteDraftCreate,
    SalesCreditNoteDraftUpsert,
    SalesInvoiceCreate,
    SalesInvoiceHeaderResponse,
    SalesInvoiceLineResponse,
    SalesInvoiceLinkedDeliveryItem,
    SalesInvoiceListItem,
    SalesInvoiceStandaloneUpsert,
)
from app.services.sales_invoice_service import SalesInvoiceService
from app.services.sales_return_invoice_service import SalesReturnInvoiceService
from app.services.sales_hub_kpi_service import _invoice_header_grand_inc_vat

router = APIRouter()


def _collect_invoice_delivery_document_nos(
    inv: SalesInvoiceHeader,
    extra_document_no_by_delivery_id: dict[uuid.UUID, str | None],
) -> list[str]:
    """Fatura satırı için irsaliye belge numaraları (çoklu link + legacy tek teslimat)."""
    try:
        ordered: list[str] = []
        seen: set[str] = set()
        links = sorted(inv.invoice_delivery_links or [], key=lambda x: x.created_at)
        linked_ids: set[uuid.UUID] = set()
        for ln in links:
            linked_ids.add(ln.sales_delivery_id)
            d = ln.delivery
            if d is None:
                continue
            raw = (d.document_no or "").strip()
            if raw and raw not in seen:
                seen.add(raw)
                ordered.append(raw)
        if inv.sales_delivery_id is not None and inv.sales_delivery_id not in linked_ids:
            raw = (extra_document_no_by_delivery_id.get(inv.sales_delivery_id) or "").strip()
            if raw and raw not in seen:
                seen.add(raw)
                ordered.append(raw)
        return ordered
    except MissingGreenlet:
        return []


def _collect_invoice_delivery_ids(inv: SalesInvoiceHeader) -> list[uuid.UUID]:
    """Fatura satırı için bağlı irsaliye kimlikleri (çoklu link + legacy tek teslimat)."""
    try:
        ordered: list[uuid.UUID] = []
        seen: set[uuid.UUID] = set()
        links = sorted(inv.invoice_delivery_links or [], key=lambda x: x.created_at)
        for ln in links:
            if ln.sales_delivery_id in seen:
                continue
            seen.add(ln.sales_delivery_id)
            ordered.append(ln.sales_delivery_id)
        if inv.sales_delivery_id is not None and inv.sales_delivery_id not in seen:
            ordered.insert(0, inv.sales_delivery_id)
        return ordered
    except MissingGreenlet:
        return []


def get_sales_invoice_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesInvoiceService:
    return SalesInvoiceService(session, tenant_id=get_tenant_uuid(request))


def get_sales_return_invoice_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesReturnInvoiceService:
    return SalesReturnInvoiceService(session, tenant_id=get_tenant_uuid(request))


def _invoice_to_response(h: SalesInvoiceHeader, *, return_coverage: str = "NONE") -> dict:
    lines = sorted(h.lines, key=lambda x: (x.line_no, x.created_at))
    link_rows = sorted(h.invoice_delivery_links or [], key=lambda x: x.created_at)
    delivery_ids: list[uuid.UUID] = [x.sales_delivery_id for x in link_rows]
    linked_deliveries: list[SalesInvoiceLinkedDeliveryItem] = []
    for link in link_rows:
        try:
            d = link.delivery
        except MissingGreenlet:
            d = None
        if d is not None:
            linked_deliveries.append(
                SalesInvoiceLinkedDeliveryItem(
                    id=d.id,
                    delivery_date=d.delivery_date,
                    document_no=d.document_no,
                ),
            )
    if h.sales_delivery_id is not None and h.sales_delivery_id not in delivery_ids:
        delivery_ids = [h.sales_delivery_id, *delivery_ids]
    rc = return_coverage
    if (h.status or "").upper() != "POSTED" or (h.invoice_kind or "STANDARD").upper() != "STANDARD":
        rc = "NONE"
    payload = SalesInvoiceHeaderResponse(
        id=h.id,
        sales_order_id=h.sales_order_id,
        partner_id=h.partner_id,
        currency_code=h.currency_code,
        exchange_rate=h.exchange_rate,
        exchange_rate_date=h.exchange_rate_date,
        due_date=h.due_date,
        sales_delivery_id=h.sales_delivery_id,
        sales_delivery_ids=delivery_ids,
        linked_deliveries=linked_deliveries,
        invoice_date=h.invoice_date,
        document_no=h.document_no,
        status=h.status,
        note=h.note,
        ship_to_address_snapshot=h.ship_to_address_snapshot,
        billing_address_snapshot=h.billing_address_snapshot,
        warehouse_id=h.warehouse_id,
        invoice_kind=(h.invoice_kind or "STANDARD").strip().upper(),
        source_invoice_id=h.source_invoice_id,
        return_reason=h.return_reason,
        return_coverage=rc,
        e_invoice_uuid=h.e_invoice_uuid,
        e_invoice_status=h.e_invoice_status,
        e_invoice_sent_at=h.e_invoice_sent_at,
        e_invoice_response_at=h.e_invoice_response_at,
        e_invoice_response_code=h.e_invoice_response_code,
        e_invoice_response_note=h.e_invoice_response_note,
        e_invoice_type=h.e_invoice_type,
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
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create_and_post(body, user_id=current_user.id)
    stmt = (
        select(SalesInvoiceHeader)
        .where(SalesInvoiceHeader.id == row.id)
        .options(
            selectinload(SalesInvoiceHeader.lines),
            selectinload(SalesInvoiceHeader.invoice_delivery_links).selectinload(SalesInvoiceDeliveryLink.delivery),
        )
    )
    r = await session.execute(stmt)
    loaded = r.scalar_one()
    return APIResponse(message="Satış faturası kaydedildi.", data=_invoice_to_response(loaded))


async def _load_invoice_full(session: AsyncSession, invoice_id: uuid.UUID) -> SalesInvoiceHeader:
    stmt = (
        select(SalesInvoiceHeader)
        .where(SalesInvoiceHeader.id == invoice_id)
        .options(
            selectinload(SalesInvoiceHeader.lines),
            selectinload(SalesInvoiceHeader.invoice_delivery_links).selectinload(SalesInvoiceDeliveryLink.delivery),
        )
    )
    r = await session.execute(stmt)
    return r.scalar_one()


@router.post("/standalone", response_model=APIResponse)
async def create_standalone_invoice_draft(
    body: SalesInvoiceStandaloneUpsert,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create_standalone_draft(body, user_id=current_user.id)
    loaded = await _load_invoice_full(session, row.id)
    return APIResponse(message="Serbest fatura taslağı kaydedildi.", data=_invoice_to_response(loaded))


@router.put("/{invoice_id}/standalone", response_model=APIResponse)
async def update_standalone_invoice_draft(
    invoice_id: uuid.UUID,
    body: SalesInvoiceStandaloneUpsert,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.update_standalone_draft(invoice_id, body, user_id=current_user.id)
    loaded = await _load_invoice_full(session, invoice_id)
    return APIResponse(message="Taslak güncellendi.", data=_invoice_to_response(loaded))


@router.post("/{invoice_id}/post", response_model=APIResponse)
async def post_standalone_sales_invoice(
    invoice_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.post_standalone_invoice(invoice_id, user_id=current_user.id)
    loaded = await _load_invoice_full(session, invoice_id)
    return APIResponse(message="Serbest fatura onaylandı; stok ve cari fiş oluşturuldu.", data=_invoice_to_response(loaded))


@router.get("/{invoice_id}/returnable-lines", response_model=APIResponse)
async def get_invoice_returnable_lines(
    invoice_id: uuid.UUID,
    svc: SalesReturnInvoiceService = Depends(get_sales_return_invoice_service),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await svc.get_returnable_lines(invoice_id)
    return APIResponse(data=[x.model_dump(mode="json") for x in rows])


# --- İade faturası (CREDIT_NOTE): normal satış `POST /invoices` ile ayrı; taslak ve onay aşağıdaki uçlardadır. ---

@router.post("/credit-notes/draft", response_model=APIResponse)
async def create_sales_credit_note_draft(
    body: SalesCreditNoteDraftCreate,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesReturnInvoiceService = Depends(get_sales_return_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await svc.create_credit_note_draft(body, user_id=current_user.id)
    loaded = await _load_invoice_full(session, row.id)
    return APIResponse(message="İade faturası taslağı oluşturuldu.", data=_invoice_to_response(loaded))


@router.put("/{invoice_id}/credit-note/draft", response_model=APIResponse)
async def update_sales_credit_note_draft(
    invoice_id: uuid.UUID,
    body: SalesCreditNoteDraftUpsert,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesReturnInvoiceService = Depends(get_sales_return_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.update_credit_note_draft(invoice_id, body, user_id=current_user.id)
    loaded = await _load_invoice_full(session, invoice_id)
    return APIResponse(message="İade faturası taslağı güncellendi.", data=_invoice_to_response(loaded))


@router.post("/{invoice_id}/credit-note/post", response_model=APIResponse)
async def post_sales_credit_note(
    invoice_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesReturnInvoiceService = Depends(get_sales_return_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.post_credit_note(invoice_id, user_id=current_user.id)
    loaded = await _load_invoice_full(session, invoice_id)
    return APIResponse(
        message="İade faturası onaylandı; stok girişi ve satış iade (SI) cari fişi oluşturuldu.",
        data=_invoice_to_response(loaded),
    )


@router.put("/{invoice_id}/replace", response_model=APIResponse)
async def replace_sales_invoice(
    invoice_id: uuid.UUID,
    body: SalesInvoiceCreate,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Sipariş bazlı kayıtlı satış faturasını yerinde günceller (rollback + aynı belge no ile yeniden oluştur)."""
    row = await svc.replace_and_post(invoice_id, body, user_id=current_user.id)
    loaded = await _load_invoice_full(session, row.id)
    return APIResponse(message="Satış faturası güncellendi.", data=_invoice_to_response(loaded))


@router.put("/{invoice_id}/standalone/replace", response_model=APIResponse)
async def replace_standalone_invoice(
    invoice_id: uuid.UUID,
    body: SalesInvoiceStandaloneUpsert,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Kayıtlı serbest faturayı yerinde günceller (rollback + aynı belge no ile yeniden oluştur + onayla)."""
    row = await svc.replace_standalone(invoice_id, body, user_id=current_user.id)
    loaded = await _load_invoice_full(session, row.id)
    return APIResponse(message="Serbest fatura güncellendi.", data=_invoice_to_response(loaded))


@router.put("/{invoice_id}/credit-note/replace", response_model=APIResponse)
async def replace_sales_credit_note(
    invoice_id: uuid.UUID,
    body: SalesCreditNoteDraftCreate,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesReturnInvoiceService = Depends(get_sales_return_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Kayıtlı iade faturasını yerinde günceller (rollback + aynı belge no ile yeniden oluştur + onayla). Kilit yalnız e-Fatura."""
    row = await svc.replace_credit_note(invoice_id, body, user_id=current_user.id)
    loaded = await _load_invoice_full(session, row.id)
    return APIResponse(message="İade faturası güncellendi.", data=_invoice_to_response(loaded))


@router.get("", response_model=APIResponse)
async def list_sales_invoices(
    skip: int = 0,
    limit: int = Query(100, ge=1, le=500),
    status: str | None = Query(None, description="Örn. POSTED"),
    invoice_kind: str | None = Query(None, description="STANDARD veya CREDIT_NOTE"),
    partner_id: uuid.UUID | None = None,
    document_no: str | None = Query(None, description="Fatura belge no (içerir)"),
    order_document_no: str | None = Query(None, description="Sipariş belge no (içerir)"),
    invoice_date_from: date | None = None,
    invoice_date_to: date | None = None,
    due_date_from: date | None = Query(None, description="Vade tarihi (başlangıç)"),
    due_date_to: date | None = Query(None, description="Vade tarihi (bitiş)"),
    currency_code: str | None = Query(None, description="Para birimi (3 harf)"),
    warehouse_id: uuid.UUID | None = Query(None, description="Stok çıkış deposu"),
    e_invoice_status: str | None = Query(None, description="e-Fatura durumu (içerir veya tam eşleşme)"),
    source_invoice_document_no: str | None = Query(None, description="Kaynak fatura belge no (iade, içerir)"),
    sales_order_id: uuid.UUID | None = Query(None, description="Siparişe bağlı faturaları süz"),
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    stmt = (
        select(SalesInvoiceHeader, SalesOrderHeader)
        .outerjoin(
            SalesOrderHeader,
            SalesInvoiceHeader.sales_order_id == SalesOrderHeader.id,
        )
        .options(
            selectinload(SalesInvoiceHeader.lines),
            selectinload(SalesInvoiceHeader.invoice_delivery_links).selectinload(
                SalesInvoiceDeliveryLink.delivery,
            ),
        )
    )
    if status and status.strip():
        stmt = stmt.where(SalesInvoiceHeader.status == status.strip().upper())
    if invoice_kind and invoice_kind.strip():
        stmt = stmt.where(SalesInvoiceHeader.invoice_kind == invoice_kind.strip().upper())
    if partner_id is not None:
        stmt = stmt.where(SalesInvoiceHeader.partner_id == partner_id)
    if document_no and document_no.strip():
        frag = f"%{document_no.strip()}%"
        stmt = stmt.where(
            SalesInvoiceHeader.document_no.isnot(None),
            SalesInvoiceHeader.document_no.ilike(frag),
        )
    if order_document_no and order_document_no.strip():
        frag = f"%{order_document_no.strip()}%"
        stmt = stmt.where(
            SalesOrderHeader.document_no.isnot(None),
            SalesOrderHeader.document_no.ilike(frag),
        )
    if invoice_date_from is not None:
        stmt = stmt.where(SalesInvoiceHeader.invoice_date >= invoice_date_from)
    if invoice_date_to is not None:
        stmt = stmt.where(SalesInvoiceHeader.invoice_date <= invoice_date_to)
    if due_date_from is not None:
        stmt = stmt.where(SalesInvoiceHeader.due_date >= due_date_from)
    if due_date_to is not None:
        stmt = stmt.where(SalesInvoiceHeader.due_date <= due_date_to)
    if currency_code and currency_code.strip():
        stmt = stmt.where(SalesInvoiceHeader.currency_code == currency_code.strip().upper()[:3])
    if warehouse_id is not None:
        stmt = stmt.where(SalesInvoiceHeader.warehouse_id == warehouse_id)
    if e_invoice_status and e_invoice_status.strip():
        frag = f"%{e_invoice_status.strip()}%"
        stmt = stmt.where(SalesInvoiceHeader.e_invoice_status.ilike(frag))
    if source_invoice_document_no and source_invoice_document_no.strip():
        SourceInvoice = aliased(SalesInvoiceHeader)
        frag = f"%{source_invoice_document_no.strip()}%"
        stmt = stmt.join(
            SourceInvoice,
            SalesInvoiceHeader.source_invoice_id == SourceInvoice.id,
        ).where(
            SourceInvoice.document_no.isnot(None),
            SourceInvoice.document_no.ilike(frag),
        )
    if sales_order_id is not None:
        stmt = stmt.where(SalesInvoiceHeader.sales_order_id == sales_order_id)
    stmt = (
        stmt.order_by(SalesInvoiceHeader.invoice_date.desc(), SalesInvoiceHeader.created_at.desc())
        .offset(skip)
        .limit(limit)
    )
    r = await session.execute(stmt)
    paired = list(r.all())
    extra_ids: set[uuid.UUID] = set()
    for inv, _ord in paired:
        link_ids = {ln.sales_delivery_id for ln in (inv.invoice_delivery_links or [])}
        if inv.sales_delivery_id is not None and inv.sales_delivery_id not in link_ids:
            extra_ids.add(inv.sales_delivery_id)
    extra_docs: dict[uuid.UUID, str | None] = {}
    if extra_ids:
        stmt_d = select(SalesDeliveryHeader.id, SalesDeliveryHeader.document_no).where(SalesDeliveryHeader.id.in_(extra_ids))
        dr = await session.execute(stmt_d)
        for did, doc in dr.all():
            extra_docs[did] = doc

    # İade faturalarının kaynak satış faturası belge no'ları (CREDIT_NOTE → source).
    src_inv_ids = {inv.source_invoice_id for inv, _ord in paired if inv.source_invoice_id is not None}
    src_inv_docs: dict[uuid.UUID, str | None] = {}
    if src_inv_ids:
        stmt_s = select(SalesInvoiceHeader.id, SalesInvoiceHeader.document_no).where(
            SalesInvoiceHeader.id.in_(src_inv_ids),
        )
        sr = await session.execute(stmt_s)
        for sid, sdoc in sr.all():
            src_inv_docs[sid] = sdoc

    cov_ids = [
        inv.id
        for inv, _ord in paired
        if (inv.status or "").strip().upper() == "POSTED"
        and (inv.invoice_kind or "STANDARD").strip().upper() == "STANDARD"
    ]
    cov_map = await svc.return_coverage_for_standard_posted_ids(cov_ids)
    ram_map = await svc.returnable_amount_local_for_standard_posted_ids(cov_ids)

    items: list[SalesInvoiceListItem] = []
    for inv, ord_hdr in paired:
        delivery_nos = _collect_invoice_delivery_document_nos(inv, extra_docs)
        rc = cov_map.get(inv.id, "NONE")
        ram = ram_map.get(inv.id, Decimal("0"))
        items.append(
            SalesInvoiceListItem(
                id=inv.id,
                sales_order_id=inv.sales_order_id,
                order_document_no=ord_hdr.document_no if ord_hdr else None,
                partner_id=inv.partner_id,
                currency_code=(inv.currency_code or "TRY").strip().upper()[:3],
                invoice_date=inv.invoice_date,
                document_no=inv.document_no,
                status=inv.status,
                invoice_kind=(inv.invoice_kind or "STANDARD").strip().upper(),
                source_invoice_id=inv.source_invoice_id,
                source_invoice_document_no=(
                    src_inv_docs.get(inv.source_invoice_id) if inv.source_invoice_id else None
                ),
                return_reason=inv.return_reason,
                return_coverage=rc,
                returnable_amount_local=ram,
                due_date=inv.due_date,
                warehouse_id=inv.warehouse_id,
                grand_total_inc_vat=_invoice_header_grand_inc_vat(inv),
                sales_delivery_ids=_collect_invoice_delivery_ids(inv),
                e_invoice_uuid=inv.e_invoice_uuid,
                e_invoice_status=inv.e_invoice_status,
                e_invoice_sent_at=inv.e_invoice_sent_at,
                e_invoice_type=inv.e_invoice_type,
                linked_delivery_document_nos=delivery_nos,
            )
        )
    return APIResponse(data=[x.model_dump(mode="json") for x in items])


@router.get("/{invoice_id}", response_model=APIResponse)
async def get_sales_invoice(
    invoice_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    stmt = (
        select(SalesInvoiceHeader)
        .where(SalesInvoiceHeader.id == invoice_id)
        .options(
            selectinload(SalesInvoiceHeader.lines),
            selectinload(SalesInvoiceHeader.invoice_delivery_links).selectinload(SalesInvoiceDeliveryLink.delivery),
        )
    )
    r = await session.execute(stmt)
    loaded = r.scalar_one_or_none()
    if not loaded:
        raise ERPException(status_code=404, detail="Fatura bulunamadı.")
    cov_map = await svc.return_coverage_for_standard_posted_ids([loaded.id])
    return APIResponse(
        data=_invoice_to_response(loaded, return_coverage=cov_map.get(loaded.id, "NONE")),
    )


@router.post("/{invoice_id}/e-invoice/send", response_model=APIResponse)
async def send_sales_invoice_e_invoice(
    invoice_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.mark_e_invoice_sent(invoice_id)
    stmt = (
        select(SalesInvoiceHeader)
        .where(SalesInvoiceHeader.id == invoice_id)
        .options(
            selectinload(SalesInvoiceHeader.lines),
            selectinload(SalesInvoiceHeader.invoice_delivery_links).selectinload(SalesInvoiceDeliveryLink.delivery),
        )
    )
    r = await session.execute(stmt)
    loaded = r.scalar_one()
    return APIResponse(message="e-Fatura gönderim kaydı oluşturuldu.", data=_invoice_to_response(loaded))


@router.delete("/{invoice_id}", response_model=APIResponse)
async def delete_sales_invoice(
    invoice_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    meta = (
        await session.execute(
            select(
                SalesInvoiceHeader.status,
                SalesInvoiceHeader.sales_order_id,
                SalesInvoiceHeader.invoice_kind,
            ).where(
                SalesInvoiceHeader.id == invoice_id,
            ),
        )
    ).first()
    if not meta:
        raise ERPException(status_code=404, detail="Fatura bulunamadı.")
    st_raw, so_id, inv_kind = meta[0], meta[1], meta[2]
    kind_upper = (inv_kind or "STANDARD").strip().upper()
    if (st_raw or "").strip().upper() == "DRAFT" and (so_id is None or kind_upper == "CREDIT_NOTE"):
        await svc.delete_standalone_draft(invoice_id)
        msg = (
            "İade faturası taslağı silindi."
            if kind_upper == "CREDIT_NOTE"
            else "Serbest fatura taslağı silindi."
        )
        return APIResponse(message=msg)
    await svc.delete_and_rollback(invoice_id, user_id=current_user.id)
    return APIResponse(message="Fatura silindi; stok hareketleri ve bağlı cari fiş geri alındı.")
