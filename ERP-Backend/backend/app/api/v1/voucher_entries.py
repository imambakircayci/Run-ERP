"""KOBİ fiş girişi API — fi_documents dışında."""

import uuid
from collections.abc import Iterable
from datetime import date

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.core.exceptions import ERPException
from app.models.finance.cash_transaction_type import CashTransactionTypeRow
from app.models.finance.kasa_currency_adaptation import KasaCurrencyAdaptation
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.kasa_currency_adaptation import (
    KasaCurrencyAdaptationCreate,
    KasaCurrencyAdaptationResponse,
    KasaCurrencyAdaptationUpdate,
)
from app.schemas.user_bank_code import (
    UserBankCodeCreate,
    UserBankCodeKeyBody,
    UserBankCodePutBody,
)
from app.schemas.voucher_entry import (
    VoucherEntryCreate,
    VoucherEntryHeaderPatch,
    VoucherEntryResponse,
    VoucherEntryUpdate,
)
from app.services.tcmb_bank_branch_service import list_public_branches_for_bank
from app.services.user_bank_code_service import UserBankCodeService
from app.services.voucher_entry_service import VoucherEntryService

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


def _to_response(hdr, creator_map: dict[uuid.UUID, str] | None = None) -> dict:
    out = VoucherEntryResponse.model_validate(hdr).model_dump(mode="json")
    uid = hdr.created_by
    if uid and creator_map is not None:
        out["created_by_display"] = creator_map.get(uid)
    else:
        out["created_by_display"] = None
    return out


# Meta uçları, `/{entry_id}` (UUID) ile çakışmasın diye önce tanımlanır.
@router.get("/meta/cash-transaction-types", response_model=APIResponse)
async def list_cash_transaction_types(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    result = await session.execute(
        select(CashTransactionTypeRow).order_by(
            CashTransactionTypeRow.cash_trans_type_num,
        ),
    )
    rows = result.scalars().all()
    return APIResponse(
        data=[
            {
                "cash_trans_type_num": r.cash_trans_type_num,
                "cash_trans_type": r.cash_trans_type,
                "dc_indicator": r.dc_indicator,
            }
            for r in rows
        ],
    )


@router.post("/meta/kasa-currency-adaptations", response_model=APIResponse)
async def create_kasa_currency_adaptation(
    body: KasaCurrencyAdaptationCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = KasaCurrencyAdaptation(
        kasa_code=body.kasa_code.strip(),
        company_code=body.company_code.strip(),
        currency_seq=body.currency_seq.strip(),
        account_number=body.account_number.strip(),
        currency_label=body.currency_label.strip().upper(),
    )
    session.add(row)
    try:
        await session.flush()
    except IntegrityError as e:
        await session.rollback()
        raise ERPException(
            status_code=400,
            detail="Bu kasa / şirket / para birimi kombinasyonu zaten kayıtlı.",
        ) from e
    return APIResponse(
        message="Kayıt eklendi.",
        data=KasaCurrencyAdaptationResponse.model_validate(row).model_dump(mode="json"),
    )


@router.put("/meta/kasa-currency-adaptations/{row_id}", response_model=APIResponse)
async def update_kasa_currency_adaptation(
    row_id: uuid.UUID,
    body: KasaCurrencyAdaptationUpdate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await session.get(KasaCurrencyAdaptation, row_id)
    if not row:
        raise ERPException(status_code=404, detail="Kayıt bulunamadı.")
    data = body.model_dump(exclude_unset=True)
    if "kasa_code" in data and data["kasa_code"] is not None:
        row.kasa_code = data["kasa_code"].strip()
    if "company_code" in data and data["company_code"] is not None:
        row.company_code = data["company_code"].strip()
    if "currency_seq" in data and data["currency_seq"] is not None:
        row.currency_seq = data["currency_seq"].strip()
    if "account_number" in data and data["account_number"] is not None:
        row.account_number = data["account_number"].strip()
    if "currency_label" in data and data["currency_label"] is not None:
        row.currency_label = data["currency_label"].strip().upper()
    try:
        await session.flush()
    except IntegrityError as e:
        await session.rollback()
        raise ERPException(
            status_code=400,
            detail="Bu kasa / şirket / para birimi kombinasyonu zaten kayıtlı.",
        ) from e
    return APIResponse(
        message="Kayıt güncellendi.",
        data=KasaCurrencyAdaptationResponse.model_validate(row).model_dump(mode="json"),
    )


@router.delete("/meta/kasa-currency-adaptations/{row_id}", response_model=APIResponse)
async def delete_kasa_currency_adaptation(
    row_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await session.get(KasaCurrencyAdaptation, row_id)
    if not row:
        raise ERPException(status_code=404, detail="Kayıt bulunamadı.")
    await session.delete(row)
    return APIResponse(message="Silindi.")


@router.get("/meta/general-bank-codes", response_model=APIResponse)
async def list_general_bank_codes_for_tenant(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await UserBankCodeService(session).list_general_templates()
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/meta/user-bank-codes", response_model=APIResponse)
async def list_user_bank_codes(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await UserBankCodeService(session).list_all()
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.post("/meta/user-bank-codes", response_model=APIResponse)
async def create_user_bank_code(
    body: UserBankCodeCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await UserBankCodeService(session).create(body)
    return APIResponse(
        message="Banka uyarlaması eklendi.",
        data=row.model_dump(mode="json"),
    )


@router.get("/meta/bank-branches", response_model=APIResponse)
async def list_bank_branches_for_bank(
    bankcode: str = Query(..., min_length=5, max_length=5),
    bank: str = Query(..., min_length=1, max_length=4),
    _session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await list_public_branches_for_bank(bankcode, bank)
    return APIResponse(data=rows)


@router.put("/meta/user-bank-codes", response_model=APIResponse)
async def update_user_bank_code(
    body: UserBankCodePutBody,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await UserBankCodeService(session).update(body)
    return APIResponse(
        message="Banka uyarlaması güncellendi.",
        data=row.model_dump(mode="json"),
    )


@router.delete("/meta/user-bank-codes", response_model=APIResponse)
async def delete_user_bank_code(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
    body: UserBankCodeKeyBody = Body(...),
) -> APIResponse:
    await UserBankCodeService(session).delete(
        body.company_code,
        body.bankcode,
        body.bank,
        body.branch,
        body.bank_acc_num,
    )
    return APIResponse(message="Silindi.")


@router.get("", response_model=APIResponse)
async def list_voucher_entries(
    skip: int = 0,
    limit: int = 100,
    status: str | None = None,
    partner_id: uuid.UUID | None = None,
    only_with_partner: bool = False,
    fiscal_year: int | None = Query(default=None, ge=2000, le=2100),
    document_date_from: date | None = None,
    document_date_to: date | None = None,
    cash_journal_id: uuid.UUID | None = None,
    bank_account_id: uuid.UUID | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await VoucherEntryService(session).list_entries(
        skip=skip,
        limit=limit,
        status=status,
        partner_id=partner_id,
        only_with_partner=only_with_partner,
        fiscal_year=fiscal_year,
        document_date_from=document_date_from,
        document_date_to=document_date_to,
        cash_journal_id=cash_journal_id,
        bank_account_id=bank_account_id,
    )
    creator_map = await _creator_display_map(session, (r.created_by for r in rows))
    return APIResponse(data=[_to_response(r, creator_map) for r in rows])


@router.post("/draft", response_model=APIResponse)
async def create_voucher_draft(
    body: VoucherEntryCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).create_draft(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    cm = await _creator_display_map(session, [row.created_by])
    return APIResponse(message="Taslak kaydedildi.", data=_to_response(row, cm))


@router.get("/{entry_id}", response_model=APIResponse)
async def get_voucher_entry(
    entry_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await VoucherEntryService(session).get(entry_id)
    if not row:
        raise ERPException(status_code=404, detail="Fiş bulunamadı.")
    cm = await _creator_display_map(session, [row.created_by])
    return APIResponse(data=_to_response(row, cm))


@router.post("", response_model=APIResponse)
async def create_voucher_entry(
    body: VoucherEntryCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).create_posted(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    cm = await _creator_display_map(session, [row.created_by])
    return APIResponse(message="Belge kaydedildi.", data=_to_response(row, cm))


@router.put("/{entry_id}", response_model=APIResponse)
async def update_voucher_entry(
    entry_id: uuid.UUID,
    body: VoucherEntryUpdate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).update_draft_and_post(entry_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    cm = await _creator_display_map(session, [row.created_by])
    return APIResponse(message="Belge kaydedildi.", data=_to_response(row, cm))


@router.patch("/{entry_id}/draft", response_model=APIResponse)
async def update_voucher_draft(
    entry_id: uuid.UUID,
    body: VoucherEntryUpdate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).update_draft(entry_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    cm = await _creator_display_map(session, [row.created_by])
    return APIResponse(message="Taslak güncellendi.", data=_to_response(row, cm))


@router.patch("/{entry_id}/header", response_model=APIResponse)
async def patch_voucher_entry_header(
    entry_id: uuid.UUID,
    body: VoucherEntryHeaderPatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).patch_posted_header(entry_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    cm = await _creator_display_map(session, [row.created_by])
    return APIResponse(message="Belge başlığı güncellendi.", data=_to_response(row, cm))


@router.post("/{entry_id}/cancel", response_model=APIResponse)
async def cancel_voucher_entry(
    entry_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).cancel(entry_id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    cm = await _creator_display_map(session, [row.created_by])
    return APIResponse(message="Fiş iptal edildi.", data=_to_response(row, cm))


@router.delete("/{entry_id}", response_model=APIResponse)
async def delete_voucher_entry(
    entry_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        await VoucherEntryService(session).delete_voucher(entry_id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Fiş silindi.", data=None)
