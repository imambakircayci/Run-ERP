"""Şube, banka hesabı ve kasa defteri tanımları."""

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_any_permission, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import ACCOUNTING_SETUP_MANAGE, ACCOUNTING_GL_VIEW, VOUCHER_ENTRY_VIEW
from app.models.finance.bank_account import BankAccount
from app.models.finance.gl_account import GlAccount
from app.models.user import User
from app.schemas.accounting import (
    BankAccountCreate,
    BankAccountResponse,
    BranchCreate,
    BranchResponse,
    BranchUpdate,
    CashJournalCreate,
    CashJournalResolveResponse,
    CashJournalResponse,
)
from app.schemas.common import APIResponse
from app.services.accounting_setup_service import AccountingSetupService
from app.services.voucher_entry_service import VoucherEntryService

router = APIRouter()


async def _bank_account_to_response(session: AsyncSession, row: BankAccount) -> dict:
    gl = await session.get(GlAccount, row.gl_account_id)
    d = BankAccountResponse.model_validate(row).model_dump(mode="json")
    if gl and (gl.currency_restriction or "").strip():
        d["gl_currency_restriction"] = gl.currency_restriction.strip().upper()
    else:
        d["gl_currency_restriction"] = None
    return d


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


@router.patch("/branches/{branch_id}", response_model=APIResponse)
async def update_branch(
    branch_id: uuid.UUID,
    body: BranchUpdate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_SETUP_MANAGE)),
) -> APIResponse:
    try:
        row = await AccountingSetupService(session).update_branch(branch_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(
        message="Şube güncellendi.",
        data=BranchResponse.model_validate(row).model_dump(mode="json"),
    )


@router.get("/bank-accounts", response_model=APIResponse)
async def list_bank_accounts(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_GL_VIEW)),
) -> APIResponse:
    rows = await AccountingSetupService(session).list_bank_accounts()
    data = [await _bank_account_to_response(session, r) for r in rows]
    return APIResponse(data=data)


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
        data=await _bank_account_to_response(session, row),
    )


@router.get("/cash-journals/voucher-balance-summary", response_model=APIResponse)
async def cash_journal_voucher_balance_summary(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_any_permission(ACCOUNTING_GL_VIEW, VOUCHER_ENTRY_VIEW)),
) -> APIResponse:
    """Onaylı fişlerden kasa defteri bazında borç / alacak / bakiye."""
    raw = await VoucherEntryService(session).cash_journal_voucher_balance_rows()
    data = [
        {
            "cash_journal_id": str(r["cash_journal_id"]),
            "borc_total": str(r["borc_total"]),
            "alacak_total": str(r["alacak_total"]),
            "bakiye": str(r["bakiye"]),
        }
        for r in raw
    ]
    return APIResponse(data=data)


@router.get("/bank-accounts/voucher-balance-summary", response_model=APIResponse)
async def bank_account_voucher_balance_summary(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_any_permission(ACCOUNTING_GL_VIEW, VOUCHER_ENTRY_VIEW)),
) -> APIResponse:
    """Onaylı fişlerden banka hesabı bazında borç / alacak / bakiye."""
    raw = await VoucherEntryService(session).bank_account_voucher_balance_rows()
    data = [
        {
            "bank_account_id": str(r["bank_account_id"]),
            "borc_total": str(r["borc_total"]),
            "alacak_total": str(r["alacak_total"]),
            "bakiye": str(r["bakiye"]),
        }
        for r in raw
    ]
    return APIResponse(data=data)


@router.get("/cash-journals", response_model=APIResponse)
async def list_cash_journals(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_GL_VIEW)),
) -> APIResponse:
    rows = await AccountingSetupService(session).list_cash_journals()
    out: list[dict] = []
    for r in rows:
        gl = await session.get(GlAccount, r.gl_account_id)
        d = CashJournalResponse.model_validate(r).model_dump(mode="json")
        d["gl_account_code"] = gl.code if gl else None
        d["gl_account_name"] = gl.name if gl else None
        out.append(d)
    return APIResponse(data=out)


@router.get("/cash-journals/resolve-account", response_model=APIResponse)
async def resolve_cash_journal_account(
    company_code: str,
    journal_number: str,
    currency_code: str,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(ACCOUNTING_GL_VIEW)),
) -> APIResponse:
    try:
        gl, ada = await AccountingSetupService(session).resolve_cash_journal_gl(
            company_code,
            journal_number,
            currency_code,
        )
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    payload = CashJournalResolveResponse(
        gl_account_id=gl.id,
        gl_account_code=gl.code,
        gl_account_name=gl.name,
        adaptation_account_number=ada.account_number.strip(),
    )
    return APIResponse(data=payload.model_dump(mode="json"))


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
    gl = await session.get(GlAccount, row.gl_account_id)
    d = CashJournalResponse.model_validate(row).model_dump(mode="json")
    d["gl_account_code"] = gl.code if gl else None
    d["gl_account_name"] = gl.name if gl else None
    return APIResponse(
        message="Kasa oluşturuldu.",
        data=d,
    )
