import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.api.v1.procurement_creator_display import creator_display_map
from app.core.exceptions import ERPException
from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.models.procurement.purchase_requisition_line import PurchaseRequisitionLine
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.procurement import (
    PurchaseOrderCreate,
    PurchaseOrderHeaderResponse,
    PurchaseOrderLinkedRequisitionRef,
    PurchaseOrderLineResponse,
)
from app.services.purchase_order_service import PurchaseOrderService
from app.services.purchase_requisition_service import PurchaseRequisitionService

router = APIRouter()


def _header_to_response(
    h: PurchaseOrderHeader,
    *,
    has_purchase_receipt: bool = False,
    pr_document_no: str | None = None,
    linked_purchase_requisitions: list[PurchaseOrderLinkedRequisitionRef] | None = None,
    creator_names: dict[uuid.UUID, str] | None = None,
) -> dict:
    lines = sorted(h.lines, key=lambda x: x.line_no)
    created_by_name = None
    if h.created_by and creator_names:
        created_by_name = creator_names.get(h.created_by)
    payload = PurchaseOrderHeaderResponse(
        id=h.id,
        partner_id=h.partner_id,
        order_date=h.order_date,
        document_no=h.document_no,
        reference_no=h.reference_no,
        purchase_requisition_id=h.purchase_requisition_id,
        purchase_requisition_document_no=pr_document_no,
        branch_id=h.branch_id,
        status=h.status,
        currency_code=h.currency_code,
        created_by=h.created_by,
        created_by_name=created_by_name,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[PurchaseOrderLineResponse.model_validate(x) for x in lines],
        has_purchase_receipt=has_purchase_receipt,
        linked_purchase_requisitions=list(linked_purchase_requisitions or []),
    )
    return payload.model_dump(mode="json")


async def _requisition_doc_map(
    session: AsyncSession, pr_ids: list[uuid.UUID | None]
) -> dict[uuid.UUID, str | None]:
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


async def _pr_line_id_to_requisition_header_map(
    session: AsyncSession, pr_line_ids: set[uuid.UUID]
) -> dict[uuid.UUID, uuid.UUID]:
    if not pr_line_ids:
        return {}
    stmt = select(PurchaseRequisitionLine.id, PurchaseRequisitionLine.header_id).where(
        PurchaseRequisitionLine.id.in_(pr_line_ids),
    )
    result = await session.execute(stmt)
    return {r[0]: r[1] for r in result.all()}


async def _build_po_linked_requisition_refs(
    session: AsyncSession,
    rows: list[PurchaseOrderHeader],
) -> dict[uuid.UUID, list[PurchaseOrderLinkedRequisitionRef]]:
    """Sipariş başlığı satırlarındaki `purchase_requisition_line_id` ve başlık `purchase_requisition_id` birleşiminden
    benzersiz SAT listesi (sıra: önce başlık işaretçisi, sonra satır no'ya göre)."""
    pr_line_ids: set[uuid.UUID] = set()
    for r in rows:
        for ln in r.lines:
            if ln.purchase_requisition_line_id is not None:
                pr_line_ids.add(ln.purchase_requisition_line_id)
    line_to_hdr = await _pr_line_id_to_requisition_header_map(session, pr_line_ids)

    all_hdr_ids: set[uuid.UUID] = set()
    per_po: dict[uuid.UUID, list[uuid.UUID]] = {}
    for r in rows:
        ordered: list[uuid.UUID] = []
        seen: set[uuid.UUID] = set()

        def add(hid: uuid.UUID | None) -> None:
            if hid is None or hid in seen:
                return
            seen.add(hid)
            ordered.append(hid)
            all_hdr_ids.add(hid)

        if r.purchase_requisition_id is not None:
            add(r.purchase_requisition_id)
        for ln in sorted(r.lines, key=lambda x: x.line_no):
            plid = ln.purchase_requisition_line_id
            if plid is not None and plid in line_to_hdr:
                add(line_to_hdr[plid])
        per_po[r.id] = ordered

    doc_map = await _requisition_doc_map(session, list(all_hdr_ids))
    out: dict[uuid.UUID, list[PurchaseOrderLinkedRequisitionRef]] = {}
    for po_id, hdr_list in per_po.items():
        out[po_id] = [
            PurchaseOrderLinkedRequisitionRef(id=hid, document_no=doc_map.get(hid)) for hid in hdr_list
        ]
    return out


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
    pr_map = await _requisition_doc_map(session, [r.purchase_requisition_id for r in rows])
    linked_refs_by_po = await _build_po_linked_requisition_refs(session, rows)
    header_ids = [r.id for r in rows]
    linked = await service.header_ids_with_purchase_receipt_links(header_ids)
    creator_names = await creator_display_map(session, (r.created_by for r in rows))
    return APIResponse(
        data=[
            _header_to_response(
                r,
                has_purchase_receipt=(r.id in linked),
                pr_document_no=pr_map.get(r.purchase_requisition_id) if r.purchase_requisition_id else None,
                linked_purchase_requisitions=linked_refs_by_po.get(r.id, []),
                creator_names=creator_names,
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
    pr_map = await _requisition_doc_map(session, [row.purchase_requisition_id])
    linked_refs_by_po = await _build_po_linked_requisition_refs(session, [row])
    linked = await service.header_ids_with_purchase_receipt_links([row.id])
    creator_names = await creator_display_map(session, [row.created_by])
    return APIResponse(
        data=_header_to_response(
            row,
            has_purchase_receipt=(row.id in linked),
            pr_document_no=pr_map.get(row.purchase_requisition_id) if row.purchase_requisition_id else None,
            linked_purchase_requisitions=linked_refs_by_po.get(row.id, []),
            creator_names=creator_names,
        ),
    )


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
    pr_map = await _requisition_doc_map(session, [row.purchase_requisition_id])
    linked_refs_by_po = await _build_po_linked_requisition_refs(session, [row])
    linked = await service.header_ids_with_purchase_receipt_links([row.id])
    creator_names = await creator_display_map(session, [row.created_by])
    return APIResponse(
        data=_header_to_response(
            row,
            has_purchase_receipt=(row.id in linked),
            pr_document_no=pr_map.get(row.purchase_requisition_id) if row.purchase_requisition_id else None,
            linked_purchase_requisitions=linked_refs_by_po.get(row.id, []),
            creator_names=creator_names,
        ),
    )


@router.post("", response_model=APIResponse)
async def create_purchase_order(
    body: PurchaseOrderCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    service = PurchaseOrderService(session)
    row = await service.create(body, user_id=current_user.id)
    pr_map = await _requisition_doc_map(session, [row.purchase_requisition_id])
    linked_refs_by_po = await _build_po_linked_requisition_refs(session, [row])
    creator_names = await creator_display_map(session, [row.created_by])
    return APIResponse(
        message="Satınalma siparişi oluşturuldu.",
        data=_header_to_response(
            row,
            pr_document_no=pr_map.get(row.purchase_requisition_id) if row.purchase_requisition_id else None,
            linked_purchase_requisitions=linked_refs_by_po.get(row.id, []),
            creator_names=creator_names,
        ),
    )


@router.delete("/{order_id}", response_model=APIResponse)
async def delete_purchase_order(
    order_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    await PurchaseOrderService(session).delete_open(order_id)
    return APIResponse(message="Satınalma siparişi silindi.")
