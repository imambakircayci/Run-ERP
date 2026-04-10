"""Şube, banka hesabı ve kasa defteri tanımları."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import ACCOUNTING_SETUP_MANAGE, ACCOUNTING_GL_VIEW
from app.models.user import User
from app.schemas.accounting import (
    BankAccountCreate,
    BankAccountResponse,
    BranchCreate,
    BranchResponse,
    CashJournalCreate,
    CashJournalResponse,
)
from app.schemas.common import APIResponse
from app.services.accounting_setup_service import AccountingSetupService

router = APIRouter()


@router.get("/branches", response_model=APIResponse)
async def list_branches(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_GL_VIEW)),
) -> APIResponse:
    rows = await AccountingSetupService(session).list_branches()
    return APIResponse(data=[BranchResponse.model_validate(r).model_dump(mode="json") for r in rows])


@router.post("/branches", response_model=APIResponse)
async def create_branch(
    body: BranchCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_SETUP_MANAGE)),
) -> APIResponse:
    try:
        row = await AccountingSetupService(session).create_branch(body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(
        message="Şube oluşturuldu.",
        data=BranchResponse.model_validate(row).model_dump(mode="json"),
    )


@router.get("/bank-accounts", response_model=APIResponse)
async def list_bank_accounts(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_GL_VIEW)),
) -> APIResponse:
    rows = await AccountingSetupService(session).list_bank_accounts()
    return APIResponse(
        data=[BankAccountResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.post("/bank-accounts", response_model=APIResponse)
async def create_bank_account(
    body: BankAccountCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_SETUP_MANAGE)),
) -> APIResponse:
    try:
        row = await AccountingSetupService(session).create_bank_account(body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(
        message="Banka hesabı oluşturuldu.",
        data=BankAccountResponse.model_validate(row).model_dump(mode="json"),
    )


@router.get("/cash-journals", response_model=APIResponse)
async def list_cash_journals(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_GL_VIEW)),
) -> APIResponse:
    rows = await AccountingSetupService(session).list_cash_journals()
    return APIResponse(
        data=[CashJournalResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.post("/cash-journals", response_model=APIResponse)
async def create_cash_journal(
    body: CashJournalCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_SETUP_MANAGE)),
) -> APIResponse:
    try:
        row = await AccountingSetupService(session).create_cash_journal(body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(
        message="Kasa defteri oluşturuldu.",
        data=CashJournalResponse.model_validate(row).model_dump(mode="json"),
    )
