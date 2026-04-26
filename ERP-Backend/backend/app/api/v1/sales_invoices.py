import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import selectinload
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
    SalesInvoiceCreate,
    SalesInvoiceHeaderResponse,
    SalesInvoiceLineResponse,
    SalesInvoiceLinkedDeliveryItem,
    SalesInvoiceListItem,
)
from app.services.sales_invoice_service import SalesInvoiceService

router = APIRouter()


def _collect_invoice_delivery_document_nos(
    inv: SalesInvoiceHeader,
    extra_document_no_by_delivery_id: dict[uuid.UUID, str | None],
) -> list[str]:
    """Fatura satırı için irsaliye belge numaraları (çoklu link + legacy tek teslimat)."""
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


def get_sales_invoice_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesInvoiceService:
    return SalesInvoiceService(session, tenant_id=get_tenant_uuid(request))


def _invoice_to_response(h: SalesInvoiceHeader) -> dict:
    lines = sorted(h.lines, key=lambda x: x.created_at)
    link_rows = sorted(h.invoice_delivery_links or [], key=lambda x: x.created_at)
    delivery_ids: list[uuid.UUID] = [x.sales_delivery_id for x in link_rows]
    linked_deliveries: list[SalesInvoiceLinkedDeliveryItem] = []
    for link in link_rows:
        d = link.delivery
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
    payload = SalesInvoiceHeaderResponse(
        id=h.id,
        sales_order_id=h.sales_order_id,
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


@router.get("", response_model=APIResponse)
async def list_sales_invoices(
    skip: int = 0,
    limit: int = Query(100, ge=1, le=500),
    status: str | None = Query(None, description="Örn. POSTED"),
    partner_id: uuid.UUID | None = None,
    document_no: str | None = Query(None, description="Fatura belge no (içerir)"),
    order_document_no: str | None = Query(None, description="Sipariş belge no (içerir)"),
    invoice_date_from: date | None = None,
    invoice_date_to: date | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    stmt = (
        select(SalesInvoiceHeader, SalesOrderHeader)
        .join(
            SalesOrderHeader,
            SalesInvoiceHeader.sales_order_id == SalesOrderHeader.id,
        )
        .options(
            selectinload(SalesInvoiceHeader.invoice_delivery_links).selectinload(
                SalesInvoiceDeliveryLink.delivery,
            ),
        )
    )
    if status and status.strip():
        stmt = stmt.where(SalesInvoiceHeader.status == status.strip().upper())
    if partner_id is not None:
        stmt = stmt.where(SalesOrderHeader.partner_id == partner_id)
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

    items: list[SalesInvoiceListItem] = []
    for inv, ord_hdr in paired:
        delivery_nos = _collect_invoice_delivery_document_nos(inv, extra_docs)
        items.append(
            SalesInvoiceListItem(
                id=inv.id,
                sales_order_id=inv.sales_order_id,
                order_document_no=ord_hdr.document_no,
                partner_id=ord_hdr.partner_id,
                currency_code=(ord_hdr.currency_code or "TRY").strip().upper()[:3],
                invoice_date=inv.invoice_date,
                document_no=inv.document_no,
                status=inv.status,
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
    return APIResponse(data=_invoice_to_response(loaded))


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
    svc: SalesInvoiceService = Depends(get_sales_invoice_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    await svc.delete_and_rollback(invoice_id, user_id=current_user.id)
    return APIResponse(message="Fatura silindi; stok hareketleri ve bağlı cari fiş geri alındı.")
