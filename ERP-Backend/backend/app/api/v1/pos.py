"""POS terminal/defter modülü endpoint'leri.

Endpoints
---------
GET    /pos/terminals                         → liste (active_only filtre)
POST   /pos/terminals                         → yeni POS terminali
GET    /pos/terminals/{id}                    → detay
PATCH  /pos/terminals/{id}                    → alan güncelleme
POST   /pos/receipts                          → POS tahsilatı (komisyon dahil 2 voucher)
GET    /pos/movements                         → POS fişleri listesi (header_text marker)
"""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.pos import (
    PosReceiptCreate,
    PosReceiptResponse,
    PosSettleRequest,
    PosTerminalCreate,
    PosTerminalPatch,
    PosTerminalResponse,
)
from app.services.pos_service import (
    PENDING_MARKER,
    SETTLED_MARKER,
    PosService,
    is_commission_voucher,
    is_pending,
)

router = APIRouter()


def _terminal_dict(row) -> dict:
    return PosTerminalResponse.model_validate(row).model_dump(mode="json")


# ============ Terminal CRUD ============


@router.get("/terminals", response_model=APIResponse)
async def list_terminals(
    active_only: bool = Query(False),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await PosService(session).list_terminals(active_only=active_only)
    return APIResponse(data=[_terminal_dict(r) for r in rows])


@router.post("/terminals", response_model=APIResponse)
async def create_terminal(
    body: PosTerminalCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await PosService(session).create_terminal(body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="POS terminali oluşturuldu.", data=_terminal_dict(row))


@router.get("/terminals/{terminal_id}", response_model=APIResponse)
async def get_terminal(
    terminal_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await PosService(session).get_terminal(terminal_id)
    if row is None:
        raise ERPException(status_code=404, detail="POS terminali bulunamadı.")
    return APIResponse(data=_terminal_dict(row))


@router.patch("/terminals/{terminal_id}", response_model=APIResponse)
async def patch_terminal(
    terminal_id: uuid.UUID,
    body: PosTerminalPatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await PosService(session).patch_terminal(terminal_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="POS terminali güncellendi.", data=_terminal_dict(row))


# ============ Receipt + Movements ============


@router.post("/receipts", response_model=APIResponse)
async def create_receipt(
    body: PosReceiptCreate,
    session: AsyncSession = Depends(get_tenant_session),
    user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        out = await PosService(session).create_receipt(body, created_by=user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    resp = PosReceiptResponse.model_validate(out).model_dump(mode="json")
    return APIResponse(message="POS tahsilatı kaydedildi.", data=resp)


@router.post("/movements/{voucher_id}/settle", response_model=APIResponse)
async def settle_pos_receipt(
    voucher_id: uuid.UUID,
    body: PosSettleRequest,
    session: AsyncSession = Depends(get_tenant_session),
    user: User = Depends(get_current_user),
) -> APIResponse:
    """BEKLEYEN POS receipt'i bankaya transfer et — komisyon voucher'ı yazılır."""
    try:
        out = await PosService(session).settle_receipt(
            voucher_id,
            body,
            created_by=user.id,
        )
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    resp = PosReceiptResponse.model_validate(out).model_dump(mode="json")
    return APIResponse(message="POS tahsilatı bankaya aktarıldı.", data=resp)


@router.get("/movements", response_model=APIResponse)
async def list_movements(
    pos_terminal_id: uuid.UUID | None = Query(None),
    date_from: date | None = Query(None, description="YYYY-MM-DD ≤ document_date"),
    date_to: date | None = Query(None, description="YYYY-MM-DD ≥ document_date"),
    limit: int = Query(500, ge=1, le=2000),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await PosService(session).list_movements(
        terminal_id=pos_terminal_id,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
    )
    def _derive_status(h: str | None) -> str:
        if is_commission_voucher(h):
            return "KOMISYON"
        if is_pending(h):
            return "BEKLEYEN"
        if h and SETTLED_MARKER in h:
            return "AKTARILDI"
        return "AKTARILDI"

    return APIResponse(
        data=[
            {
                "id": str(r.id),
                "document_date": r.document_date.isoformat(),
                "document_number_10": r.document_number_10,
                "voucher_type": r.voucher_type,
                "amount_local": str(r.amount_local),
                "currency_code": r.currency_code,
                "header_text": r.header_text,
                "value_date": r.due_date.isoformat() if r.due_date else None,
                "status": _derive_status(r.header_text),
                "partner_id": str(r.partner_id) if r.partner_id else None,
                "bank_account_id": str(r.bank_account_id) if r.bank_account_id else None,
                "dc_indicator": r.dc_indicator,
                "expense_settlement_type": r.expense_settlement_type,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    )
