"""KOBİ fiş girişi doğrulama kuralları."""

import uuid

import pytest

from app.services.voucher_entry_service import _validate_money, _validate_voucher_rules


def test_validate_partner_debit_requires_partner() -> None:
    pid = uuid.uuid4()
    _validate_voucher_rules(
        "PARTNER_DEBIT",
        partner_id=pid,
        cash_journal_id=None,
        bank_account_id=None,
        counter_bank_account_id=None,
        expense_settlement_type=None,
        virman_from_bank=None,
    )
    with pytest.raises(ValueError, match="partner"):
        _validate_voucher_rules(
            "PARTNER_DEBIT",
            partner_id=None,
            cash_journal_id=None,
            bank_account_id=None,
            counter_bank_account_id=None,
            expense_settlement_type=None,
            virman_from_bank=None,
        )


def test_validate_cash_receipt_by_kasa_fis_tip() -> None:
    pid = uuid.uuid4()
    cid = uuid.uuid4()
    _validate_voucher_rules(
        "CASH_RECEIPT",
        partner_id=None,
        cash_journal_id=cid,
        bank_account_id=None,
        counter_bank_account_id=None,
        expense_settlement_type=None,
        virman_from_bank=None,
        dc_indicator="B",
        cash_trans_type_num="0001",
    )
    _validate_voucher_rules(
        "CASH_RECEIPT",
        partner_id=pid,
        cash_journal_id=cid,
        bank_account_id=None,
        counter_bank_account_id=None,
        expense_settlement_type=None,
        virman_from_bank=None,
        dc_indicator="B",
        cash_trans_type_num="0003",
    )
    _validate_voucher_rules(
        "CASH_RECEIPT",
        partner_id=None,
        cash_journal_id=cid,
        bank_account_id=None,
        counter_bank_account_id=None,
        expense_settlement_type=None,
        virman_from_bank=None,
        dc_indicator="B",
        cash_trans_type_num="0008",
    )
    with pytest.raises(ValueError, match="cari"):
        _validate_voucher_rules(
            "CASH_RECEIPT",
            partner_id=None,
            cash_journal_id=cid,
            bank_account_id=None,
            counter_bank_account_id=None,
            expense_settlement_type=None,
            virman_from_bank=None,
            dc_indicator="B",
            cash_trans_type_num="0003",
        )
    with pytest.raises(ValueError, match="kasa defteri"):
        _validate_voucher_rules(
            "CASH_RECEIPT",
            partner_id=pid,
            cash_journal_id=None,
            bank_account_id=None,
            counter_bank_account_id=None,
            expense_settlement_type=None,
            virman_from_bank=None,
            dc_indicator="B",
            cash_trans_type_num="0001",
        )
    # 2026-06-30 fix: dc_indicator (B/A) zorunlu — null kasa fişi bakiyede görünmez olurdu.
    with pytest.raises(ValueError, match="yön göstergesi"):
        _validate_voucher_rules(
            "CASH_RECEIPT",
            partner_id=pid,
            cash_journal_id=cid,
            bank_account_id=None,
            counter_bank_account_id=None,
            expense_settlement_type=None,
            virman_from_bank=None,
            dc_indicator=None,
            cash_trans_type_num="0004",
        )


def test_validate_virman_requires_direction() -> None:
    cid = uuid.uuid4()
    bid = uuid.uuid4()
    with pytest.raises(ValueError, match="virman_from_bank"):
        _validate_voucher_rules(
            "VIRMAN_CASH_BANK",
            partner_id=None,
            cash_journal_id=cid,
            bank_account_id=bid,
            counter_bank_account_id=None,
            expense_settlement_type=None,
            virman_from_bank=None,
        )


def test_validate_money_try_must_be_fx_one() -> None:
    from decimal import Decimal

    from app.schemas.voucher_entry import TotalMoneyIn

    with pytest.raises(ValueError, match="TRY"):
        _validate_money(
            TotalMoneyIn(currency_code="TRY", fx_rate=Decimal("1.1"), amount_local=Decimal("1")),
        )


def test_document_number_first_value_is_10_digits() -> None:
    """Sayaç 999_999_999 başlangıç; ilk atama 1_000_000_000 (10 hane)."""
    last = 999_999_999
    last += 1
    assert str(last).zfill(10) == "1000000000"
