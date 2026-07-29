"""Muhasebe (GL / FI belge / posting) şemaları."""

from __future__ import annotations

import re
import uuid
from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

DcIndicator = Literal["B", "A"]


class GlAccountCreate(BaseModel):
    code: str = Field(..., max_length=64)
    name: str = Field(..., max_length=512)
    account_type: str = Field(..., max_length=32)
    account_class: str | None = Field(None, max_length=16)
    normal_balance: DcIndicator
    is_reconciliation: bool = False
    reconciliation_kind: str | None = Field(None, max_length=20)
    parent_id: uuid.UUID | None = None
    is_postable: bool = True
    currency_restriction: str | None = Field(None, max_length=3)
    is_active: bool = True


class GlAccountResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name: str
    account_type: str
    account_class: str | None
    normal_balance: str
    is_reconciliation: bool
    reconciliation_kind: str | None
    parent_id: uuid.UUID | None
    is_postable: bool
    currency_restriction: str | None
    is_active: bool


class GlAccountImportItem(BaseModel):
    code: str
    name: str
    account_type: str
    account_class: str | None = None
    normal_balance: DcIndicator
    is_reconciliation: bool = False
    reconciliation_kind: str | None = None
    is_postable: bool = True


class GlAccountImportRequest(BaseModel):
    accounts: list[GlAccountImportItem]
    replace_existing: bool = False


class GlAccountMappingCreate(BaseModel):
    mapping_type: str = Field(..., max_length=64)
    partner_role: str | None = Field(None, max_length=20)
    bank_account_id: uuid.UUID | None = None
    cash_journal_id: uuid.UUID | None = None
    debit_account_id: uuid.UUID | None = None
    credit_account_id: uuid.UUID | None = None
    priority: int = 0
    is_active: bool = True
    note: str | None = None


class GlAccountMappingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    mapping_type: str
    partner_role: str | None
    bank_account_id: uuid.UUID | None
    cash_journal_id: uuid.UUID | None
    debit_account_id: uuid.UUID | None
    credit_account_id: uuid.UUID | None
    priority: int
    is_active: bool
    note: str | None


class BranchCreate(BaseModel):
    code: str = Field(..., max_length=32)
    name: str = Field(..., max_length=255)
    is_active: bool = True
    is_default: bool = False
    sort_order: int = 0
    description: str | None = Field(None, max_length=2000)
    # e-Belge gönderen (GİB supplier) kimlik + adres
    legal_name: str | None = Field(None, max_length=512)
    tax_office: str | None = Field(None, max_length=255)
    address_line: str | None = Field(None, max_length=2000)
    city: str | None = Field(None, max_length=128)
    district: str | None = Field(None, max_length=128)
    postal_code: str | None = Field(None, max_length=16)
    country: str | None = Field(None, max_length=2)


class BranchUpdate(BaseModel):
    name: str | None = Field(None, max_length=255)
    is_active: bool | None = None
    is_default: bool | None = None
    sort_order: int | None = Field(None, ge=0)
    description: str | None = Field(None, max_length=2000)
    legal_name: str | None = Field(None, max_length=512)
    tax_office: str | None = Field(None, max_length=255)
    address_line: str | None = Field(None, max_length=2000)
    city: str | None = Field(None, max_length=128)
    district: str | None = Field(None, max_length=128)
    postal_code: str | None = Field(None, max_length=16)
    country: str | None = Field(None, max_length=2)


class BranchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name: str
    is_active: bool
    is_default: bool
    sort_order: int
    description: str | None
    legal_name: str | None = None
    tax_office: str | None = None
    address_line: str | None = None
    city: str | None = None
    district: str | None = None
    postal_code: str | None = None
    country: str | None = None


class BankAccountCreate(BaseModel):
    code: str = Field(..., max_length=64)
    name: str = Field(..., max_length=255)
    gl_account_id: uuid.UUID | None = None
    branch_id: uuid.UUID
    iban: str | None = Field(None, max_length=34)
    bank_name: str | None = Field(None, max_length=255)
    bank_branch_name: str | None = Field(None, max_length=255)
    bank_branch_code: str | None = Field(None, max_length=64)
    account_number: str | None = Field(None, max_length=64)
    swift_bic: str | None = Field(None, max_length=11)
    currency_code: str | None = Field(None, max_length=3)
    notes: str | None = Field(None, max_length=2000)
    is_active: bool = True

    @field_validator("gl_account_id", mode="before")
    @classmethod
    def empty_bank_gl_account_id(cls, v: object) -> uuid.UUID | None:
        if v is None:
            return None
        if isinstance(v, str) and not str(v).strip():
            return None
        return v  # type: ignore[return-value]

    @field_validator(
        "iban",
        "bank_name",
        "bank_branch_name",
        "bank_branch_code",
        "account_number",
        "swift_bic",
        "currency_code",
        "notes",
        mode="before",
    )
    @classmethod
    def strip_optional_text(cls, v: object) -> str | None:
        if v is None:
            return None
        if not isinstance(v, str):
            return v  # type: ignore[return-value]
        t = v.strip()
        return t if t else None

    @field_validator("swift_bic", mode="after")
    @classmethod
    def upper_swift(cls, v: str | None) -> str | None:
        if not v:
            return None
        return v.upper()

    @field_validator("iban", mode="after")
    @classmethod
    def compact_iban(cls, v: str | None) -> str | None:
        if not v:
            return None
        return re.sub(r"\s+", "", v).upper()

    @field_validator("currency_code", mode="after")
    @classmethod
    def norm_currency(cls, v: str | None) -> str | None:
        if not v:
            return None
        u = v.upper()
        if len(u) != 3:
            raise ValueError("Para birimi üç harf olmalıdır.")
        return u


class BankAccountResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    branch_id: uuid.UUID
    code: str
    name: str
    gl_account_id: uuid.UUID | None
    iban: str | None
    bank_name: str | None = None
    bank_branch_name: str | None = None
    bank_branch_code: str | None = None
    account_number: str | None = None
    swift_bic: str | None = None
    currency_code: str | None = None
    notes: str | None = None
    is_active: bool
    gl_currency_restriction: str | None = Field(
        default=None,
        description="Banka GL para birimi kısıtı; doluysa fiş PB ile eşleşmeli.",
    )


class CashJournalCreate(BaseModel):
    """Kasa defteri oluşturma (GL bağlantısı kullanılmıyor)."""

    company_code: str = Field(..., min_length=1, max_length=4)
    journal_number: str = Field(..., min_length=1, max_length=4)
    name: str = Field(..., min_length=1, max_length=30)
    currency_code: str = Field(..., min_length=3, max_length=3)
    branch_id: uuid.UUID
    is_active: bool = True

    @field_validator("branch_id", mode="before")
    @classmethod
    def empty_branch_id(cls, v: object) -> uuid.UUID:
        """Boş string veya sadece boşluk JSON'dan gelirse doğrulama hatası oluşmasın."""
        if v is None:
            raise ValueError("branch_id zorunludur.")
        if isinstance(v, str) and not str(v).strip():
            raise ValueError("branch_id zorunludur.")
        return v  # type: ignore[return-value]


class CashJournalResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    branch_id: uuid.UUID
    company_code: str
    journal_number: str
    currency_code: str
    name: str
    gl_account_id: uuid.UUID | None = None
    gl_account_code: str | None = None
    gl_account_name: str | None = None
    is_active: bool
