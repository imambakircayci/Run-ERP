import pytest
from pydantic import ValidationError

from app.schemas.general_bank_code import GeneralBankCodeCreate


def test_general_bank_code_create_ok() -> None:
    row = GeneralBankCodeCreate(
        bankcode="ABCDE",
        bank="1",
        bankdesc="Test bank",
        bankacc="123",
        currency="TRY",
        checkacc=None,
        swift=None,
    )
    assert row.bank == "0001"
    assert row.bankcode == "ABCDE"


def test_general_bank_code_create_invalid_bankcode() -> None:
    with pytest.raises(ValidationError):
        GeneralBankCodeCreate(
            bankcode="ABCD",
            bank="1",
            currency="TRY",
        )


def test_general_bank_code_swift_ok() -> None:
    row = GeneralBankCodeCreate(
        bankcode="ABCDE",
        bank="12",
        currency="TRY",
        swift="TRBKTRISXXX",
    )
    assert row.swift == "TRBKTRISXXX"


def test_general_bank_code_swift_invalid() -> None:
    with pytest.raises(ValidationError):
        GeneralBankCodeCreate(
            bankcode="ABCDE",
            bank="1",
            currency="TRY",
            swift="SHORT",
        )
