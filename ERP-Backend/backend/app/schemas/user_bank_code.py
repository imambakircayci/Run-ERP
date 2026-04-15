import re
from typing import Any

from pydantic import BaseModel, Field, computed_field, field_validator

from app.schemas.general_bank_code import _norm_bank, _norm_bankcode, _norm_currency, _norm_swift

_COMPANY_RE = re.compile(r"^[0-9]{4}$")
_BRANCH_RE = re.compile(r"^[0-9A-Z]{5}$")
_IBAN_TR_RE = re.compile(r"^TR[0-9]{24}$")


def _norm_bank_acc_num(v: Any) -> str:
    t = re.sub(r"\s+", "", str(v or "").strip())
    if not t:
        raise ValueError("Hesap numarası zorunludur.")
    if len(t) > 34:
        raise ValueError("Hesap numarası en fazla 34 karakter olabilir.")
    return t


def _optional_iban(v: Any) -> str | None:
    if v is None:
        return None
    t = str(v).strip().replace(" ", "").upper()
    if not t:
        return None
    if not _IBAN_TR_RE.match(t):
        raise ValueError("IBAN geçerli bir TR IBAN formatında olmalıdır (TR + 24 rakam).")
    return t


class UserBankCodeBase(BaseModel):
    bankdesc: str = Field(default="", max_length=255)
    iban: str | None = None
    bankacc: str | None = Field(default=None, max_length=64)
    currency: str = Field(..., min_length=3, max_length=3)
    checkacc: str | None = Field(default=None, max_length=64)
    swift: str | None = None
    address_line1: str | None = Field(default=None, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=128)
    district: str | None = Field(default=None, max_length=128)
    postal_code: str | None = Field(default=None, max_length=16)
    country_code: str | None = Field(default=None, max_length=2)

    @field_validator("bankdesc", mode="before")
    @classmethod
    def strip_desc(cls, value: Any) -> str:
        return str(value or "").strip()

    @field_validator("currency", mode="before")
    @classmethod
    def v_currency(cls, value: Any) -> str:
        return _norm_currency(value)

    @field_validator("swift", mode="before")
    @classmethod
    def v_swift(cls, value: Any) -> str | None:
        return _norm_swift(value)

    @field_validator("iban", mode="before")
    @classmethod
    def v_iban(cls, value: Any) -> str | None:
        return _optional_iban(value)

    @field_validator("country_code", mode="before")
    @classmethod
    def v_country(cls, value: Any) -> str | None:
        if value is None:
            return None
        t = str(value).strip().upper()
        if not t:
            return None
        if len(t) != 2 or not t.isalpha():
            raise ValueError("Ülke kodu 2 harf ISO olmalıdır.")
        return t


class UserBankCodeCreate(UserBankCodeBase):
    company_code: str = Field(..., min_length=4, max_length=4)
    bankcode: str = Field(..., min_length=5, max_length=5)
    bank: str = Field(..., min_length=1, max_length=4)
    branch: str = Field(..., min_length=1, max_length=5)
    bank_acc_num: str = Field(..., min_length=1, max_length=34)

    @field_validator("company_code", mode="before")
    @classmethod
    def v_company(cls, value: Any) -> str:
        t = str(value or "").strip()
        if not _COMPANY_RE.match(t):
            raise ValueError("Şirket kodu tam 4 rakam olmalıdır.")
        return t

    @field_validator("bankcode", mode="before")
    @classmethod
    def v_bankcode(cls, value: Any) -> str:
        return _norm_bankcode(value)

    @field_validator("bank", mode="before")
    @classmethod
    def v_bank(cls, value: Any) -> str:
        return _norm_bank(value)

    @field_validator("branch", mode="before")
    @classmethod
    def v_branch(cls, value: Any) -> str:
        t = str(value or "").strip().upper()
        if not _BRANCH_RE.match(t):
            raise ValueError("Şube kodu tam 5 karakter (0-9, A-Z) olmalıdır.")
        return t

    @field_validator("bank_acc_num", mode="before")
    @classmethod
    def v_bank_acc_num(cls, value: Any) -> str:
        return _norm_bank_acc_num(value)


class UserBankCodeUpdate(BaseModel):
    bankdesc: str | None = Field(default=None, max_length=255)
    iban: str | None = None
    bankacc: str | None = Field(default=None, max_length=64)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    checkacc: str | None = Field(default=None, max_length=64)
    swift: str | None = None
    address_line1: str | None = Field(default=None, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=128)
    district: str | None = Field(default=None, max_length=128)
    postal_code: str | None = Field(default=None, max_length=16)
    country_code: str | None = Field(default=None, max_length=2)

    @field_validator("bankdesc", mode="before")
    @classmethod
    def strip_desc(cls, value: Any) -> str | None:
        if value is None:
            return None
        return str(value).strip()

    @field_validator("currency", mode="before")
    @classmethod
    def v_currency(cls, value: Any) -> str | None:
        if value is None:
            return None
        return _norm_currency(value)

    @field_validator("swift", mode="before")
    @classmethod
    def v_swift(cls, value: Any) -> str | None:
        if value is None:
            return None
        return _norm_swift(value)

    @field_validator("iban", mode="before")
    @classmethod
    def v_iban(cls, value: Any) -> str | None:
        if value is None:
            return None
        return _optional_iban(value)

    @field_validator("country_code", mode="before")
    @classmethod
    def v_country(cls, value: Any) -> str | None:
        if value is None:
            return None
        t = str(value).strip().upper()
        if not t:
            return None
        if len(t) != 2 or not t.isalpha():
            raise ValueError("Ülke kodu 2 harf ISO olmalıdır.")
        return t


class UserBankCodePutBody(UserBankCodeUpdate):
    company_code: str = Field(..., min_length=4, max_length=4)
    bankcode: str = Field(..., min_length=5, max_length=5)
    bank: str = Field(..., min_length=1, max_length=4)
    branch: str = Field(..., min_length=1, max_length=5)
    bank_acc_num: str = Field(..., min_length=1, max_length=34)

    @field_validator("company_code", mode="before")
    @classmethod
    def v_company(cls, value: Any) -> str:
        t = str(value or "").strip()
        if not _COMPANY_RE.match(t):
            raise ValueError("Şirket kodu tam 4 rakam olmalıdır.")
        return t

    @field_validator("bankcode", mode="before")
    @classmethod
    def v_bankcode(cls, value: Any) -> str:
        return _norm_bankcode(value)

    @field_validator("bank", mode="before")
    @classmethod
    def v_bank(cls, value: Any) -> str:
        return _norm_bank(value)

    @field_validator("branch", mode="before")
    @classmethod
    def v_branch(cls, value: Any) -> str:
        t = str(value or "").strip().upper()
        if not _BRANCH_RE.match(t):
            raise ValueError("Şube kodu tam 5 karakter (0-9, A-Z) olmalıdır.")
        return t

    @field_validator("bank_acc_num", mode="before")
    @classmethod
    def v_bank_acc_num(cls, value: Any) -> str:
        return _norm_bank_acc_num(value)


class UserBankCodeKeyBody(BaseModel):
    company_code: str = Field(..., min_length=4, max_length=4)
    bankcode: str = Field(..., min_length=5, max_length=5)
    bank: str = Field(..., min_length=1, max_length=4)
    branch: str = Field(..., min_length=1, max_length=5)
    bank_acc_num: str = Field(..., min_length=1, max_length=34)

    @field_validator("company_code", mode="before")
    @classmethod
    def v_company(cls, value: Any) -> str:
        t = str(value or "").strip()
        if not _COMPANY_RE.match(t):
            raise ValueError("Şirket kodu tam 4 rakam olmalıdır.")
        return t

    @field_validator("bankcode", mode="before")
    @classmethod
    def v_bankcode(cls, value: Any) -> str:
        return _norm_bankcode(value)

    @field_validator("bank", mode="before")
    @classmethod
    def v_bank(cls, value: Any) -> str:
        return _norm_bank(value)

    @field_validator("branch", mode="before")
    @classmethod
    def v_branch(cls, value: Any) -> str:
        t = str(value or "").strip().upper()
        if not _BRANCH_RE.match(t):
            raise ValueError("Şube kodu tam 5 karakter (0-9, A-Z) olmalıdır.")
        return t

    @field_validator("bank_acc_num", mode="before")
    @classmethod
    def v_bank_acc_num(cls, value: Any) -> str:
        return _norm_bank_acc_num(value)


class UserBankCodeResponse(UserBankCodeBase):
    company_code: str
    bankcode: str
    bank: str
    branch: str
    bank_acc_num: str

    model_config = {"from_attributes": True}

    @computed_field
    @property
    def bank_key(self) -> str:
        return f"{self.bank}-{self.branch}"
