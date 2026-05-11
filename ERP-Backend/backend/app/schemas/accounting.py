"""Muhasebe (GL / FI belge / posting) şemaları."""

from __future__ import annotations

import re
import uuid
from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

DcIndicator = Literal["B", "A"]
FiDocumentStatus = Literal["draft", "posted", "reversed"]
CashBankKind = Literal["receipt", "payment"]
PartnerPostingKind = Literal["receipt_from_customer", "payment_to_vendor"]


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


class FiManualLineCreate(BaseModel):
    line_no: int = Field(..., ge=1)
    gl_account_id: uuid.UUID
    dc_indicator: DcIndicator
    amount_doc: Decimal = Field(..., gt=0)
    document_currency_code: str = Field(..., min_length=3, max_length=3)
    fx_rate: Decimal = Field(default=Decimal("1"), gt=0)
    amount_local: Decimal = Field(..., gt=0)
    local_currency_code: str = Field(..., min_length=3, max_length=3)
    line_text: str = Field(..., max_length=1024)
    reference_no: str | None = Field(None, max_length=128)
    posting_date: date | None = None
    ledger: str = Field(default="0L", max_length=8)
    partner_id: uuid.UUID | None = None
    partner_role: str | None = Field(None, max_length=20)
    bank_account_id: uuid.UUID | None = None
    cash_journal_id: uuid.UUID | None = None
    cost_center_id: uuid.UUID | None = None
    special_code_id: uuid.UUID | None = None
    source_module: str | None = Field(None, max_length=40)
    source_document_id: uuid.UUID | None = None
    source_line_id: uuid.UUID | None = None
    open_item_managed: bool = False
    tax_code: str | None = Field(None, max_length=32)
    tax_base_amount: Decimal | None = None
    withholding_code: str | None = Field(None, max_length=32)


class FiManualDocumentCreate(BaseModel):
    document_type: str = Field(..., max_length=40)
    branch_id: uuid.UUID
    posting_date: date
    document_date: date | None = None
    currency_code: str = Field(..., min_length=3, max_length=3)
    local_currency_code: str = Field(default="TRY", min_length=3, max_length=3)
    header_text: str | None = Field(None, max_length=1024)
    reference_no: str | None = Field(None, max_length=128)
    source_module: str | None = Field(None, max_length=40)
    source_document_id: uuid.UUID | None = None
    lines: list[FiManualLineCreate] = Field(..., min_length=2)

    @field_validator("lines")
    @classmethod
    def sort_lines(cls, v: list[FiManualLineCreate]) -> list[FiManualLineCreate]:
        return sorted(v, key=lambda x: x.line_no)


class FiUniversalJournalLineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    fi_document_id: uuid.UUID
    line_no: int
    branch_id: uuid.UUID
    gl_account_id: uuid.UUID
    gl_account_code: str
    dc_indicator: str
    amount_doc: Decimal
    document_currency_code: str
    fx_rate: Decimal
    amount_local: Decimal
    local_currency_code: str
    line_text: str
    reference_no: str | None
    posting_date: date
    ledger: str
    partner_id: uuid.UUID | None
    partner_role: str | None
    bank_account_id: uuid.UUID | None
    cash_journal_id: uuid.UUID | None
    cost_center_id: uuid.UUID | None
    special_code_id: uuid.UUID | None


class FiDocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_no: str | None
    document_type: str
    source_module: str | None
    source_document_id: uuid.UUID | None
    branch_id: uuid.UUID
    posting_date: date
    document_date: date | None
    fiscal_year: int
    posting_period: int
    currency_code: str
    local_currency_code: str
    header_text: str | None
    reference_no: str | None
    status: str
    reversal_of_id: uuid.UUID | None
    created_by: uuid.UUID | None
    created_at: object
    lines: list[FiUniversalJournalLineResponse] = Field(default_factory=list)


class CashPostingRequest(BaseModel):
    branch_id: uuid.UUID
    cash_journal_id: uuid.UUID
    kind: CashBankKind
    amount_doc: Decimal = Field(..., gt=0)
    document_currency_code: str = Field(..., min_length=3, max_length=3)
    fx_rate: Decimal = Field(default=Decimal("1"), gt=0)
    local_currency_code: str = Field(default="TRY", min_length=3, max_length=3)
    posting_date: date
    reference_no: str | None = Field(None, max_length=128)
    header_text: str | None = Field(None, max_length=1024)
    partner_id: uuid.UUID | None = None
    partner_role: str | None = Field(None, max_length=20)
    counterparty_gl_account_id: uuid.UUID
    line_text_cash: str | None = Field(None, max_length=1024)
    line_text_counterparty: str | None = Field(None, max_length=1024)


class BankPostingRequest(BaseModel):
    branch_id: uuid.UUID
    bank_account_id: uuid.UUID
    kind: CashBankKind
    amount_doc: Decimal = Field(..., gt=0)
    document_currency_code: str = Field(..., min_length=3, max_length=3)
    fx_rate: Decimal = Field(default=Decimal("1"), gt=0)
    local_currency_code: str = Field(default="TRY", min_length=3, max_length=3)
    posting_date: date
    reference_no: str | None = Field(None, max_length=128)
    header_text: str | None = Field(None, max_length=1024)
    partner_id: uuid.UUID | None = None
    partner_role: str | None = Field(None, max_length=20)
    counterparty_gl_account_id: uuid.UUID
    line_text_bank: str | None = Field(None, max_length=1024)
    line_text_counterparty: str | None = Field(None, max_length=1024)


class BranchCreate(BaseModel):
    code: str = Field(..., max_length=32)
    name: str = Field(..., max_length=255)
    is_active: bool = True
    is_default: bool = False
    sort_order: int = 0
    description: str | None = Field(None, max_length=2000)


class BranchUpdate(BaseModel):
    name: str | None = Field(None, max_length=255)
    is_active: bool | None = None
    is_default: bool | None = None
    sort_order: int | None = Field(None, ge=0)
    description: str | None = Field(None, max_length=2000)


class BranchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name: str
    is_active: bool
    is_default: bool
    sort_order: int
    description: str | None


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


class FiReverseRequest(BaseModel):
    posting_date: date | None = None


class PartnerSubledgerPostingRequest(BaseModel):
    """Cari tahsilat/ödeme: kasa veya banka ile karşı hesap (ör. 120/320)."""

    branch_id: uuid.UUID
    kind: PartnerPostingKind
    amount_doc: Decimal = Field(..., gt=0)
    document_currency_code: str = Field(..., min_length=3, max_length=3)
    fx_rate: Decimal = Field(default=Decimal("1"), gt=0)
    local_currency_code: str = Field(default="TRY", min_length=3, max_length=3)
    posting_date: date
    partner_id: uuid.UUID
    partner_role: Literal["customer", "vendor"]
    counterparty_gl_account_id: uuid.UUID
    cash_journal_id: uuid.UUID | None = None
    bank_account_id: uuid.UUID | None = None
    reference_no: str | None = Field(None, max_length=128)
    header_text: str | None = Field(None, max_length=1024)

    @model_validator(mode="after")
    def cash_xor_bank(self) -> PartnerSubledgerPostingRequest:
        cash = self.cash_journal_id
        bank = self.bank_account_id
        if (cash is None) == (bank is None):
            raise ValueError(
                "cash_journal_id veya bank_account_id alanlarından tam olarak biri dolu olmalı.",
            )
        return self
