import re
from typing import Any

from pydantic import BaseModel, Field, field_validator

_BANKCODE_RE = re.compile(r"^[A-Z0-9]{5}$")
_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
# SWIFT: 8 veya 11 karakter, harf/rakam (ör. TRBKTRISXXX)
_SWIFT_RE = re.compile(r"^[A-Z0-9]{8}$|^[A-Z0-9]{11}$")


def _norm_bankcode(v: Any) -> str:
    t = str(v or "").strip().upper()
    if not _BANKCODE_RE.match(t):
        raise ValueError("BANKCODE tam 5 karakter, yalnızca A–Z ve 0–9 olmalıdır.")
    return t


def _norm_bank(v: Any) -> str:
    raw = str(v or "").strip()
    if not raw.isdigit():
        raise ValueError("BANK 4 haneli sayı olmalıdır.")
    if len(raw) > 4:
        raise ValueError("BANK en fazla 4 hane olabilir.")
    return raw.zfill(4)


def _norm_currency(v: Any) -> str:
    t = str(v or "").strip().upper()
    if not _CURRENCY_RE.match(t):
        raise ValueError("Para birimi 3 harf ISO kodu olmalıdır (örn. TRY).")
    return t


def _norm_swift(v: Any) -> str | None:
    if v is None:
        return None
    t = str(v).strip().upper().replace(" ", "")
    if not t:
        return None
    if not _SWIFT_RE.match(t):
        raise ValueError("SWIFT 8 veya 11 karakter olmalıdır.")
    return t


class GeneralBankCodeBase(BaseModel):
    bankdesc: str = Field(default="", max_length=255)
    bankacc: str | None = Field(default=None, max_length=64)
    currency: str = Field(..., min_length=3, max_length=3)
    checkacc: str | None = Field(default=None, max_length=64)
    swift: str | None = None

    @field_validator("bankdesc", mode="before")
    @classmethod
    def strip_desc(cls, value: Any) -> str:
        return str(value or "").strip()


class GeneralBankCodeCreate(GeneralBankCodeBase):
    bankcode: str = Field(..., min_length=5, max_length=5)
    bank: str = Field(..., min_length=1, max_length=4)

    @field_validator("bankcode", mode="before")
    @classmethod
    def v_bankcode(cls, value: Any) -> str:
        return _norm_bankcode(value)

    @field_validator("bank", mode="before")
    @classmethod
    def v_bank(cls, value: Any) -> str:
        return _norm_bank(value)

    @field_validator("currency", mode="before")
    @classmethod
    def v_currency(cls, value: Any) -> str:
        return _norm_currency(value)

    @field_validator("swift", mode="before")
    @classmethod
    def v_swift(cls, value: Any) -> str | None:
        return _norm_swift(value)


class GeneralBankCodeUpdate(BaseModel):
    bankdesc: str | None = Field(default=None, max_length=255)
    bankacc: str | None = Field(default=None, max_length=64)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    checkacc: str | None = Field(default=None, max_length=64)
    swift: str | None = None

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


class GeneralBankCodeResponse(GeneralBankCodeBase):
    bankcode: str
    bank: str

    model_config = {"from_attributes": True}

    @field_validator("bankcode", mode="before")
    @classmethod
    def v_bankcode(cls, value: Any) -> str:
        return _norm_bankcode(value)

    @field_validator("bank", mode="before")
    @classmethod
    def v_bank(cls, value: Any) -> str:
        return _norm_bank(value)


class GeneralBankCodePutBody(GeneralBankCodeUpdate):
    """Anahtar + güncellenecek alanlar (gönderilmeyen alanlar değişmez)."""

    bankcode: str = Field(..., min_length=5, max_length=5)
    bank: str = Field(..., min_length=1, max_length=4)

    @field_validator("bankcode", mode="before")
    @classmethod
    def v_bankcode_key(cls, value: Any) -> str:
        return _norm_bankcode(value)

    @field_validator("bank", mode="before")
    @classmethod
    def v_bank_key(cls, value: Any) -> str:
        return _norm_bank(value)


class GeneralBankCodeDeleteQuery(BaseModel):
    bankcode: str = Field(..., min_length=5, max_length=5)
    bank: str = Field(..., min_length=1, max_length=4)

    @field_validator("bankcode", mode="before")
    @classmethod
    def v_bankcode_key(cls, value: Any) -> str:
        return _norm_bankcode(value)

    @field_validator("bank", mode="before")
    @classmethod
    def v_bank_key(cls, value: Any) -> str:
        return _norm_bank(value)
