"""Şube (branch_id) kapsamı: şema doğrulamaları ve fiş kasa/banka şube hizası."""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from pydantic import ValidationError

from app.schemas.accounting import BankAccountCreate, BranchCreate, CashJournalCreate
from app.schemas.material import MaterialCreate, MaterialPatch
from app.schemas.partner import PartnerAddressCreate, PartnerCreate, PartnerRolesCreate
from app.schemas.warehouse import WarehouseCreate
from app.services.voucher_entry_service import VoucherEntryService

_B1 = uuid.UUID("00000000-0000-4000-8000-000000000001")


def _minimal_material_create(**kwargs: object) -> MaterialCreate:
    base = dict(
        material_number="BR-TST-1",
        name="Branch test",
        material_type="finished_good",
        procurement_type="purchase",
        base_unit_of_measure_id=_B1,
    )
    base.update(kwargs)
    return MaterialCreate(**base)


def test_material_create_rejects_all_branches_with_branch_ids() -> None:
    with pytest.raises(ValueError, match="Tüm şubeler"):
        _minimal_material_create(all_branches=True, branch_ids=[_B1])


def test_material_create_allows_all_branches_without_branch_ids() -> None:
    m = _minimal_material_create(all_branches=True, branch_ids=[])
    assert m.all_branches is True


def test_material_patch_rejects_all_branches_with_branch_ids() -> None:
    with pytest.raises(ValueError, match="Tüm şubeler"):
        MaterialPatch(all_branches=True, branch_ids=[_B1])


def test_warehouse_create_requires_branch_id() -> None:
    with pytest.raises(ValidationError):
        WarehouseCreate(code="WH1", name="Depo 1")


def test_warehouse_create_with_branch_id_ok() -> None:
    w = WarehouseCreate(code="WH1", name="Depo 1", branch_id=_B1)
    assert w.branch_id == _B1


def test_bank_account_create_requires_branch_id() -> None:
    with pytest.raises(ValidationError):
        BankAccountCreate(code="B1", name="Bank")


def test_bank_account_create_ok() -> None:
    gl = uuid.uuid4()
    br = uuid.uuid4()
    b = BankAccountCreate(code="B1", name="Bank", gl_account_id=gl, branch_id=br)
    assert b.branch_id == br


def test_cash_journal_create_rejects_empty_branch_id_string() -> None:
    with pytest.raises(ValidationError, match="branch_id"):
        CashJournalCreate(
            company_code="1000",
            journal_number="100",
            name="Kasa",
            currency_code="TRY",
            branch_id="   ",
        )


def test_cash_journal_create_ok() -> None:
    cj = CashJournalCreate(
        company_code="1000",
        journal_number="100",
        name="Kasa",
        currency_code="TRY",
        branch_id=_B1,
    )
    assert cj.branch_id == _B1


def test_bank_account_create_allows_omitted_gl_account_id() -> None:
    br = uuid.uuid4()
    b = BankAccountCreate(code="B1", name="Bank", branch_id=br)
    assert b.gl_account_id is None


def test_branch_create_minimal() -> None:
    br = BranchCreate(code="SUB01", name="Şube 1")
    assert br.is_default is False
    assert br.sort_order == 0


def test_partner_create_rejects_all_branches_with_branch_ids() -> None:
    with pytest.raises(ValueError, match="Tüm şubeler"):
        PartnerCreate(
            code="PARTNER01",
            partner_type="ORGANIZATION",
            country="TR",
            legal_name="Test A.Ş.",
            addresses=[
                PartnerAddressCreate(
                    label="Merkez",
                    type="HQ",
                    country="TR",
                    city="İstanbul",
                    district="Kadıköy",
                    line1="Adres satırı",
                )
            ],
            roles=PartnerRolesCreate(is_customer=False, is_supplier=False, is_personnel=True),
            all_branches=True,
            branch_ids=[_B1],
        )


@pytest.mark.asyncio
async def test_voucher_assert_cash_journal_branch_mismatch() -> None:
    header_branch = uuid.uuid4()
    cash_journal_id = uuid.uuid4()
    cj = MagicMock()
    cj.branch_id = uuid.uuid4()

    session = AsyncMock()

    async def getter(_entity: object, pk: object) -> object | None:
        if pk == cash_journal_id:
            return cj
        return None

    session.get.side_effect = getter
    svc = VoucherEntryService(session)
    with pytest.raises(ValueError, match="Kasa defteri seçilen şubeye ait değil"):
        await svc._assert_cash_bank_branch(
            header_branch,
            cash_journal_id=cash_journal_id,
            bank_account_id=None,
            counter_bank_account_id=None,
        )


@pytest.mark.asyncio
async def test_voucher_assert_bank_account_branch_mismatch() -> None:
    header_branch = uuid.uuid4()
    bank_id = uuid.uuid4()
    ba = MagicMock()
    ba.branch_id = uuid.uuid4()

    session = AsyncMock()

    async def getter(_entity: object, pk: object) -> object | None:
        if pk == bank_id:
            return ba
        return None

    session.get.side_effect = getter
    svc = VoucherEntryService(session)
    with pytest.raises(ValueError, match="Banka hesabı seçilen şubeye ait değil"):
        await svc._assert_cash_bank_branch(
            header_branch,
            cash_journal_id=None,
            bank_account_id=bank_id,
            counter_bank_account_id=None,
        )


@pytest.mark.asyncio
async def test_voucher_assert_cash_bank_matching_branches_ok() -> None:
    branch_id = uuid.uuid4()
    cj_id = uuid.uuid4()
    ba_id = uuid.uuid4()
    cb_id = uuid.uuid4()
    cj = MagicMock()
    cj.branch_id = branch_id
    ba = MagicMock()
    ba.branch_id = branch_id
    cb = MagicMock()
    cb.branch_id = branch_id

    session = AsyncMock()

    async def getter(_entity: object, pk: object) -> object | None:
        if pk == cj_id:
            return cj
        if pk == ba_id:
            return ba
        if pk == cb_id:
            return cb
        return None

    session.get.side_effect = getter
    svc = VoucherEntryService(session)
    await svc._assert_cash_bank_branch(
        branch_id,
        cash_journal_id=cj_id,
        bank_account_id=ba_id,
        counter_bank_account_id=cb_id,
    )
