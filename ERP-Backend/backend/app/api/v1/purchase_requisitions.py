import uuid
from collections.abc import Iterable
from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.core.exceptions import ERPException
from app.core.procurement_constants import PR_STATUS_APPROVED, PR_STATUS_SUBMITTED
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.procurement import (
    PurchaseRequisitionCreate,
    PurchaseRequisitionHeaderResponse,
    PurchaseRequisitionLineResponse,
)
from app.repositories.purchase_order_repository import PurchaseOrderRepository
from app.repositories.purchase_requisition_repository import PurchaseRequisitionRepository
from app.services.purchase_requisition_service import PurchaseRequisitionService

router = APIRouter()


async def _creator_display_map(session: AsyncSession, user_ids: Iterable[uuid.UUID | None]) -> dict[uuid.UUID, str]:
    ids = {u for u in user_ids if u is not None}
    if not ids:
        return {}
    stmt = select(User.id, User.full_name, User.email).where(User.id.in_(ids))
    result = await session.execute(stmt)
    out: dict[uuid.UUID, str] = {}
    for uid, full_name, email in result.all():
        name = (full_name or "").strip()
        if not name and email:
            name = (email.split("@")[0] or "").strip() or email
        out[uid] = name or str(uid)
    return out


def _header_to_response(
    h: PurchaseRequisitionHeader,
    *,
    creator_names: dict[uuid.UUID, str] | None = None,
    has_open_po_capacity: bool | None = None,
    has_linked_purchase_order: bool = False,
) -> dict:
    lines = sorted(h.lines, key=lambda x: x.line_no)
    created_by_name = None
    if h.created_by and creator_names:
        created_by_name = creator_names.get(h.created_by)
    payload = PurchaseRequisitionHeaderResponse(
        id=h.id,
        document_no=h.document_no,
        request_date=h.request_date,
        status=h.status,
        notes=h.notes,
        branch_id=h.branch_id,
        warehouse_id=h.warehouse_id,
        partner_id=h.partner_id,
        contact_person=h.contact_person,
        created_by=h.created_by,
        created_by_name=created_by_name,
        created_at=h.created_at,
        updated_at=h.updated_at,
        lines=[PurchaseRequisitionLineResponse.model_validate(x) for x in lines],
        has_open_po_capacity=has_open_po_capacity,
        has_linked_purchase_order=has_linked_purchase_order,
    )
    return payload.model_dump(mode="json")


def _service(session: AsyncSession) -> PurchaseRequisitionService:
    return PurchaseRequisitionService(session)


@router.get("", response_model=APIResponse)
async def list_purchase_requisitions(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=500),
    status: str | None = Query(
        None,
        description="draft | submitted | approved — boşsa tümü",
    ),
    q: str | None = Query(
        None,
        max_length=200,
        description="Açıklama, belge no (SAT-…), talep no (UUID parçası) veya talep tarihi (YYYY-AA-GG / GG.AA.YYYY)",
    ),
    request_date_from: date | None = Query(
        None,
        description="Talep tarihi alt sınır (dahil), YYYY-AA-GG",
    ),
    request_date_to: date | None = Query(
        None,
        description="Talep tarihi üst sınır (dahil), YYYY-AA-GG",
    ),
    eligible_for_po: bool = Query(
        False,
        description="True ise yalnızca pozitif miktarlı satırı olan onaylı talepler (çoklu SAS için kalan miktar zorunlu değil).",
    ),
    partner_id: uuid.UUID | None = Query(
        None,
        description="Talep başlığındaki iş ortağı (formda talep personeli); boşsa tümü.",
    ),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    if status is not None and status not in ("draft", "submitted", "approved"):
        raise ERPException(
            status_code=400,
            detail="Geçersiz durum: draft, submitted veya approved süzülebilir; tümü için boş bırakın.",
        )
    if eligible_for_po and status is not None and status != PR_STATUS_APPROVED:
        raise ERPException(
            status_code=400,
            detail="eligible_for_po yalnızca onaylı talepler (status=approved) ile kullanılabilir.",
        )
    if request_date_from is not None and request_date_to is not None and request_date_from > request_date_to:
        raise ERPException(status_code=400, detail="Talep tarihi aralığı geçersiz: başlangıç bitişten sonra olamaz.")
    svc = _service(session)
    rows, total = await svc.list_paged(
        skip=skip,
        limit=limit,
        status=status,
        search=q,
        request_date_from=request_date_from,
        request_date_to=request_date_to,
        eligible_for_po=eligible_for_po,
        partner_id=partner_id,
    )
    creator_names = await _creator_display_map(session, (r.created_by for r in rows))
    po_repo = PurchaseOrderRepository(session)
    pr_ids = [r.id for r in rows]
    linked_po = await po_repo.requisition_ids_with_linked_po(pr_ids)
    return APIResponse(
        data={
            "items": [
                _header_to_response(
                    r,
                    creator_names=creator_names,
                    has_linked_purchase_order=(r.id in linked_po),
                )
                for r in rows
            ],
            "total": total,
            "skip": skip,
            "limit": limit,
        },
    )


@router.get("/{req_id}", response_model=APIResponse)
async def get_purchase_requisition(
    req_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await _service(session).get(req_id)
    if not row:
        raise ERPException(status_code=404, detail="Satınalma talebi bulunamadı.")
    creator_names = await _creator_display_map(session, [row.created_by])
    po_repo = PurchaseOrderRepository(session)
    n_po = await po_repo.count_by_purchase_requisition_id(row.id)
    po_cap: bool | None = None
    if (row.status or "").lower() == PR_STATUS_APPROVED:
        pr_repo = PurchaseRequisitionRepository(session)
        po_cap = await pr_repo.header_has_remaining_po_capacity(row.id)
    return APIResponse(
        data=_header_to_response(
            row,
            creator_names=creator_names,
            has_open_po_capacity=po_cap,
            has_linked_purchase_order=(n_po > 0),
        ),
    )


@router.post("", response_model=APIResponse)
async def create_purchase_requisition(
    body: PurchaseRequisitionCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await _service(session).create_draft(body, user_id=current_user.id)
    creator_names = await _creator_display_map(session, [row.created_by])
    return APIResponse(
        message="Satınalma talebi kaydedildi.",
        data=_header_to_response(row, creator_names=creator_names),
    )


@router.put("/{req_id}", response_model=APIResponse)
async def update_purchase_requisition(
    req_id: uuid.UUID,
    body: PurchaseRequisitionCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await _service(session).update_draft(req_id, body)
    creator_names = await _creator_display_map(session, [row.created_by])
    msg = "Talep güncellendi."
    return APIResponse(
        message=msg,
        data=_header_to_response(row, creator_names=creator_names),
    )


@router.delete("/{req_id}", response_model=APIResponse)
async def delete_purchase_requisition(
    req_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    await _service(session).delete_requisition(req_id)
    return APIResponse(message="Satınalma talebi silindi.")


@router.post("/{req_id}/submit", response_model=APIResponse)
async def submit_purchase_requisition(
    req_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await _service(session).submit(req_id)
    creator_names = await _creator_display_map(session, [row.created_by])
    n_po = await PurchaseOrderRepository(session).count_by_purchase_requisition_id(row.id)
    return APIResponse(
        message="Talep siparişe hazır hale getirildi.",
        data=_header_to_response(
            row,
            creator_names=creator_names,
            has_linked_purchase_order=(n_po > 0),
        ),
    )


@router.post("/{req_id}/approve", response_model=APIResponse)
async def approve_purchase_requisition(
    req_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await _service(session).approve(req_id)
    creator_names = await _creator_display_map(session, [row.created_by])
    n_po = await PurchaseOrderRepository(session).count_by_purchase_requisition_id(row.id)
    return APIResponse(
        message="Satınalma talebi onaylanmıştır.",
        data=_header_to_response(
            row,
            creator_names=creator_names,
            has_linked_purchase_order=(n_po > 0),
        ),
    )
