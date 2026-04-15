"""Kasa, banka ve cari alt defter post uçları."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import ACCOUNTING_FI_POST
from app.models.user import User
from app.schemas.accounting import BankPostingRequest, CashPostingRequest, PartnerSubledgerPostingRequest
from app.schemas.common import APIResponse
from app.services.fi_document_service import FiDocumentService
from app.services.subledger_posting_service import SubledgerPostingService

router = APIRouter()


@router.post("/cash", response_model=APIResponse)
async def posting_cash(
    body: CashPostingRequest,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(ACCOUNTING_FI_POST)),
) -> APIResponse:
    try:
        doc_id = await SubledgerPostingService(session).post_cash(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    detail = await FiDocumentService(session).get_document_detail(doc_id)
    return APIResponse(
        message="Kasa fişi post edildi.",
        data=detail.model_dump(mode="json") if detail else None,
    )


@router.post("/bank", response_model=APIResponse)
async def posting_bank(
    body: BankPostingRequest,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(ACCOUNTING_FI_POST)),
) -> APIResponse:
    try:
        doc_id = await SubledgerPostingService(session).post_bank(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    detail = await FiDocumentService(session).get_document_detail(doc_id)
    return APIResponse(
        message="Banka fişi post edildi.",
        data=detail.model_dump(mode="json") if detail else None,
    )


@router.post("/partner", response_model=APIResponse)
async def posting_partner(
    body: PartnerSubledgerPostingRequest,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(ACCOUNTING_FI_POST)),
) -> APIResponse:
    try:
        doc_id = await SubledgerPostingService(session).post_partner(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    detail = await FiDocumentService(session).get_document_detail(doc_id)
    return APIResponse(
        message="Cari tahsilat/ödeme fişi post edildi.",
        data=detail.model_dump(mode="json") if detail else None,
    )
