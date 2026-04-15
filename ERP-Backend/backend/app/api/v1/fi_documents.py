"""Muhasebe belgeleri (taslak, post, ters kayıt)."""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import ACCOUNTING_FI_POST, ACCOUNTING_FI_VIEW
from app.models.user import User
from app.schemas.accounting import FiManualDocumentCreate, FiReverseRequest
from app.schemas.common import APIResponse
from app.services.fi_document_service import FiDocumentService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_fi_documents(
    skip: int = 0,
    limit: int = 100,
    status: str | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_FI_VIEW)),
) -> APIResponse:
    rows = await FiDocumentService(session).list_documents(status=status, skip=skip, limit=limit)
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/{document_id}", response_model=APIResponse)
async def get_fi_document(
    document_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_FI_VIEW)),
) -> APIResponse:
    row = await FiDocumentService(session).get_document_detail(document_id)
    if not row:
        raise ERPException(status_code=404, detail="Belge bulunamadı.")
    return APIResponse(data=row.model_dump(mode="json"))


@router.post("/manual", response_model=APIResponse)
async def create_manual_fi_document(
    body: FiManualDocumentCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(ACCOUNTING_FI_POST)),
) -> APIResponse:
    try:
        doc = await FiDocumentService(session).create_manual_draft(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    detail = await FiDocumentService(session).get_document_detail(doc.id)
    return APIResponse(
        message="Taslak belge oluşturuldu.",
        data=detail.model_dump(mode="json") if detail else None,
    )


@router.post("/{document_id}/post", response_model=APIResponse)
async def post_fi_document(
    document_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_FI_POST)),
) -> APIResponse:
    try:
        await FiDocumentService(session).post_document(document_id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    detail = await FiDocumentService(session).get_document_detail(document_id)
    return APIResponse(
        message="Belge post edildi.",
        data=detail.model_dump(mode="json") if detail else None,
    )


@router.post("/{document_id}/reverse", response_model=APIResponse)
async def reverse_fi_document(
    document_id: uuid.UUID,
    body: FiReverseRequest | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(ACCOUNTING_FI_POST)),
) -> APIResponse:
    try:
        rev = await FiDocumentService(session).reverse_document(
            document_id,
            user_id=current_user.id,
            posting_date=body.posting_date if body else None,
        )
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    detail = await FiDocumentService(session).get_document_detail(rev.id)
    return APIResponse(
        message="Ters kayıt oluşturuldu ve post edildi.",
        data=detail.model_dump(mode="json") if detail else None,
    )
