"""Hesap planı ve hesap eşleme uçları."""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.accounting import (
    GlAccountCreate,
    GlAccountImportRequest,
    GlAccountMappingCreate,
    GlAccountMappingResponse,
    GlAccountResponse,
)
from app.schemas.common import APIResponse
from app.services.gl_account_service import GlAccountService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_gl_accounts(
    skip: int = 0,
    limit: int = 500,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await GlAccountService(session).list_accounts(skip=skip, limit=limit)
    return APIResponse(data=[GlAccountResponse.model_validate(r).model_dump(mode="json") for r in rows])


@router.post("", response_model=APIResponse)
async def create_gl_account(
    body: GlAccountCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await GlAccountService(session).create_account(body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(
        message="Hesap oluşturuldu.",
        data=GlAccountResponse.model_validate(row).model_dump(mode="json"),
    )


@router.post("/import", response_model=APIResponse)
async def import_gl_accounts(
    body: GlAccountImportRequest,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    stats = await GlAccountService(session).import_accounts(body)
    return APIResponse(message="İçe aktarma tamamlandı.", data=stats)


@router.get("/mappings", response_model=APIResponse)
async def list_gl_mappings(
    skip: int = 0,
    limit: int = 200,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await GlAccountService(session).list_mappings(skip=skip, limit=limit)
    return APIResponse(
        data=[GlAccountMappingResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.post("/mappings", response_model=APIResponse)
async def create_gl_mapping(
    body: GlAccountMappingCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await GlAccountService(session).create_mapping(body)
    return APIResponse(
        message="Eşleme oluşturuldu.",
        data=GlAccountMappingResponse.model_validate(row).model_dump(mode="json"),
    )


@router.get("/{account_id}", response_model=APIResponse)
async def get_gl_account(
    account_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await GlAccountService(session).get_account(account_id)
    if not row:
        raise ERPException(status_code=404, detail="Hesap bulunamadı.")
    return APIResponse(data=GlAccountResponse.model_validate(row).model_dump(mode="json"))
