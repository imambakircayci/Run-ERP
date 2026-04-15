"""KOBİ fiş girişi API — fi_documents dışında."""

import uuid

from fastapi import APIRouter, Body, Depends
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_any_permission, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import (
    VOUCHER_ENTRY_APPROVE,
    VOUCHER_ENTRY_CANCEL,
    VOUCHER_ENTRY_MANAGE,
    VOUCHER_ENTRY_TAB_ADAPTATIONS,
    VOUCHER_ENTRY_TAB_BANK,
    VOUCHER_ENTRY_TAB_FIS,
    VOUCHER_ENTRY_TAB_KASA_MASTER,
    VOUCHER_ENTRY_TAB_VIRMAN,
    VOUCHER_ENTRY_VIEW,
)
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
from app.schemas.voucher_entry import VoucherEntryCreate, VoucherEntryResponse, VoucherEntryUpdate
from app.services.user_bank_code_service import UserBankCodeService
from app.services.voucher_entry_service import VoucherEntryService

router = APIRouter()


def _to_response(hdr) -> dict:
    return VoucherEntryResponse.model_validate(hdr).model_dump(mode="json")


# Meta uçları, `/{entry_id}` (UUID) ile çakışmasın diye önce tanımlanır.
@router.get("/meta/cash-transaction-types", response_model=APIResponse)
async def list_cash_transaction_types(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(
        require_any_permission(
            VOUCHER_ENTRY_TAB_FIS,
            VOUCHER_ENTRY_TAB_BANK,
            VOUCHER_ENTRY_TAB_VIRMAN,
            VOUCHER_ENTRY_TAB_KASA_MASTER,
        ),
    ),
) -> APIResponse:
    result = await session.execute(
        select(CashTransactionTypeRow).order_by(CashTransactionTypeRow.cash_trans_type_num),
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


@router.get("/meta/kasa-currency-adaptations", response_model=APIResponse)
async def list_kasa_currency_adaptations(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_TAB_ADAPTATIONS)),
) -> APIResponse:
    result = await session.execute(
        select(KasaCurrencyAdaptation).order_by(
            KasaCurrencyAdaptation.kasa_code,
            KasaCurrencyAdaptation.company_code,
            KasaCurrencyAdaptation.currency_seq,
        ),
    )
    rows = result.scalars().all()
    return APIResponse(
        data=[
            KasaCurrencyAdaptationResponse.model_validate(r).model_dump(mode="json")
            for r in rows
        ],
    )


@router.post("/meta/kasa-currency-adaptations", response_model=APIResponse)
async def create_kasa_currency_adaptation(
    body: KasaCurrencyAdaptationCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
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
    _user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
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
    _user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
) -> APIResponse:
    row = await session.get(KasaCurrencyAdaptation, row_id)
    if not row:
        raise ERPException(status_code=404, detail="Kayıt bulunamadı.")
    await session.delete(row)
    return APIResponse(message="Silindi.")


@router.get("/meta/general-bank-codes", response_model=APIResponse)
async def list_general_bank_codes_for_tenant(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(
        require_any_permission(VOUCHER_ENTRY_TAB_ADAPTATIONS, VOUCHER_ENTRY_TAB_BANK),
    ),
) -> APIResponse:
    rows = await UserBankCodeService(session).list_general_templates()
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/meta/user-bank-codes", response_model=APIResponse)
async def list_user_bank_codes(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(
        require_any_permission(VOUCHER_ENTRY_TAB_ADAPTATIONS, VOUCHER_ENTRY_TAB_BANK),
    ),
) -> APIResponse:
    rows = await UserBankCodeService(session).list_all()
    return APIResponse(
        data=[r.model_dump(mode="json") for r in rows],
    )


@router.post("/meta/user-bank-codes", response_model=APIResponse)
async def create_user_bank_code(
    body: UserBankCodeCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
) -> APIResponse:
    row = await UserBankCodeService(session).create(body)
    return APIResponse(
        message="Banka uyarlaması eklendi.",
        data=row.model_dump(mode="json"),
    )


@router.put("/meta/user-bank-codes", response_model=APIResponse)
async def update_user_bank_code(
    body: UserBankCodePutBody,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
) -> APIResponse:
    row = await UserBankCodeService(session).update(body)
    return APIResponse(
        message="Banka uyarlaması güncellendi.",
        data=row.model_dump(mode="json"),
    )


@router.delete("/meta/user-bank-codes", response_model=APIResponse)
async def delete_user_bank_code(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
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
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_VIEW)),
) -> APIResponse:
    rows = await VoucherEntryService(session).list_entries(
        skip=skip,
        limit=limit,
        status=status,
        partner_id=partner_id,
        only_with_partner=only_with_partner,
    )
    return APIResponse(data=[_to_response(r) for r in rows])


@router.get("/{entry_id}", response_model=APIResponse)
async def get_voucher_entry(
    entry_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_VIEW)),
) -> APIResponse:
    row = await VoucherEntryService(session).get(entry_id)
    if not row:
        raise ERPException(status_code=404, detail="Fiş bulunamadı.")
    return APIResponse(data=_to_response(row))


@router.post("", response_model=APIResponse)
async def create_voucher_entry(
    body: VoucherEntryCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).create_draft(body, user_id=current_user.id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Taslak oluşturuldu.", data=_to_response(row))


@router.put("/{entry_id}", response_model=APIResponse)
async def update_voucher_entry(
    entry_id: uuid.UUID,
    body: VoucherEntryUpdate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(VOUCHER_ENTRY_MANAGE)),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).update_draft(entry_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Fiş güncellendi.", data=_to_response(row))


@router.post("/{entry_id}/approve", response_model=APIResponse)
async def approve_voucher_entry(
    entry_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_any_permission(VOUCHER_ENTRY_APPROVE, VOUCHER_ENTRY_MANAGE)),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).approve(entry_id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Fiş onaylandı.", data=_to_response(row))


@router.post("/{entry_id}/cancel", response_model=APIResponse)
async def cancel_voucher_entry(
    entry_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_any_permission(VOUCHER_ENTRY_CANCEL, VOUCHER_ENTRY_MANAGE)),
) -> APIResponse:
    try:
        row = await VoucherEntryService(session).cancel(entry_id)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Fiş iptal edildi.", data=_to_response(row))
