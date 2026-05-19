"""KOBİ fiş girişi API şemaları."""

from __future__ import annotations

import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

VoucherType = Literal[
    "PARTNER_DEBIT",
    "PARTNER_CREDIT",
    "PARTNER_VIRMAN",
    "CASH_RECEIPT",
    "BANK_PAYMENT",
    "EXPENSE",
    "VIRMAN_CASH_BANK",
    # Satınalma faturası alacak kaydı (PI). Cari etkisi PARTNER_CREDIT ile aynı yöndedir
    # (alacak); ayrı belge türü tutulması, raporlamada satınalma faturalarını manuel cari
    # alacak fişinden ayırmak içindir.
    "SUPPLIER_PURCHASE_INVOICE",
    # Satınalma iade faturası (PI iade). Cari etkisi PARTNER_DEBIT ile aynı yöndedir
    # (borç) — tedarikçinin alacağını azaltır. Otomatik olarak iade MAK belgesinden
    # üretilir; yön farkı dışında PI ile aynı alanları kullanır.
    "SUPPLIER_PURCHASE_RETURN_INVOICE",
    # Satış faturası borç kaydı (SF). Cari etkisi PARTNER_DEBIT ile aynı yöndedir;
    # raporlamada satış faturalarını manuel cari borç fişlerinden ayırmak içindir.
    "CUSTOMER_SALES_INVOICE",
    # Satış iade faturası alacak kaydı (SI). Cari etkisi PARTNER_CREDIT ile aynı yöndedir.
    "CUSTOMER_SALES_RETURN_INVOICE",
]
VoucherStatus = Literal["DRAFT", "APPROVED", "CANCELLED"]
ExpenseSettlement = Literal["CASH", "BANK", "PARTNER"]
SupplierInvoiceDocKind = Literal[
    "E_INVOICE",
    "E_ARCHIVE",
    "PAPER",
    "DELIVERY_NOTE",
    # Satınalma iade faturası (SAFI → cari); belge şeklini liste/ekranda ayırmak için.
    "INVOICE_RETURN",
]


class TotalMoneyIn(BaseModel):
    currency_code: str = Field(..., min_length=3, max_length=3)
    fx_rate: Decimal = Field(default=Decimal("1"), gt=Decimal("0"))
    amount_local: Decimal = Field(..., gt=Decimal("0"))

    @field_validator("currency_code")
    @classmethod
    def normalize_currency_iso(cls, v: str) -> str:
        s = v.strip().upper()
        if len(s) != 3 or not s.isascii() or not s.isalpha():
            raise ValueError("Para birimi 3 harfli ISO kodu olmalıdır (ör. TRY, USD, EUR).")
        return s


class VoucherLineIn(BaseModel):
    line_no: int = Field(..., ge=1)
    description: str | None = None
    vat_rate: Decimal | None = None
    amount_local: Decimal = Field(..., gt=Decimal("0"))
    maturity_date: date | None = None


class VoucherEntryCreate(BaseModel):
    branch_id: uuid.UUID
    voucher_type: VoucherType
    series_code: str = Field(..., min_length=1, max_length=4)
    fiscal_year: int = Field(..., ge=2000, le=2100)
    document_date: date
    document_time: time | None = None
    total_money: TotalMoneyIn
    partner_id: uuid.UUID | None = None
    counterparty_partner_id: uuid.UUID | None = None
    cash_journal_id: uuid.UUID | None = None
    bank_account_id: uuid.UUID | None = None
    counter_bank_account_id: uuid.UUID | None = None
    expense_settlement_type: ExpenseSettlement | None = None
    virman_from_bank: bool | None = None
    header_text: str | None = None
    cash_trans_type_num: str | None = Field(None, max_length=4)
    dc_indicator: Literal["B", "A"] | None = None
    user_bank_company_code: str | None = Field(None, min_length=4, max_length=4)
    user_bank_bankcode: str | None = Field(None, min_length=5, max_length=5)
    user_bank_bank: str | None = Field(None, min_length=4, max_length=4)
    user_bank_branch: str | None = Field(None, min_length=5, max_length=5)
    user_bank_acc_num: str | None = Field(None, min_length=1, max_length=34)
    bank_counterparty_label: str | None = Field(None, max_length=255)
    # Satınalma faturası alacak kaydı (SUPPLIER_PURCHASE_INVOICE / PI) — opsiyonel ek alanlar.
    # Diğer voucher türlerinde gönderilmez.
    supplier_invoice_no: str | None = Field(None, max_length=64)
    supplier_invoice_date: date | None = None
    supplier_invoice_doc_kind: SupplierInvoiceDocKind | None = None
    payment_term_days: int | None = Field(None, ge=0, le=3650)
    due_date: date | None = None
    taxable_amount: Decimal | None = Field(None, ge=Decimal("0"))
    # KDV ve ÖTV burada **oran (%)** olarak tutulur; tutar = matrah × oran / 100.
    # Brüt = matrah × (1 + (KDV+ÖTV)/100) — gross_amount, fiş başlığındaki amount_local ile eşleşir.
    vat_rate: Decimal | None = Field(None, ge=Decimal("0"), le=Decimal("100"))
    otv_rate: Decimal | None = Field(None, ge=Decimal("0"), le=Decimal("100"))
    gross_amount: Decimal | None = Field(None, ge=Decimal("0"))
    linked_purchase_receipt_id: uuid.UUID | None = None
    lines: list[VoucherLineIn] = Field(default_factory=list)

    @field_validator("series_code")
    @classmethod
    def upper_series(cls, v: str) -> str:
        return v.strip().upper()

    @field_validator("supplier_invoice_no", mode="before")
    @classmethod
    def trim_supplier_invoice_no(cls, v: object) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        return s or None


class VoucherEntryUpdate(BaseModel):
    branch_id: uuid.UUID | None = None
    voucher_type: VoucherType | None = None
    series_code: str | None = Field(None, min_length=1, max_length=4)
    fiscal_year: int | None = Field(None, ge=2000, le=2100)
    document_date: date | None = None
    document_time: time | None = None
    total_money: TotalMoneyIn | None = None
    partner_id: uuid.UUID | None = None
    counterparty_partner_id: uuid.UUID | None = None
    cash_journal_id: uuid.UUID | None = None
    bank_account_id: uuid.UUID | None = None
    counter_bank_account_id: uuid.UUID | None = None
    expense_settlement_type: ExpenseSettlement | None = None
    virman_from_bank: bool | None = None
    header_text: str | None = None
    cash_trans_type_num: str | None = Field(None, max_length=4)
    dc_indicator: Literal["B", "A"] | None = None
    user_bank_company_code: str | None = Field(None, min_length=4, max_length=4)
    user_bank_bankcode: str | None = Field(None, min_length=5, max_length=5)
    user_bank_bank: str | None = Field(None, min_length=4, max_length=4)
    user_bank_branch: str | None = Field(None, min_length=5, max_length=5)
    user_bank_acc_num: str | None = Field(None, min_length=1, max_length=34)
    bank_counterparty_label: str | None = Field(None, max_length=255)
    supplier_invoice_no: str | None = Field(None, max_length=64)
    supplier_invoice_date: date | None = None
    supplier_invoice_doc_kind: SupplierInvoiceDocKind | None = None
    payment_term_days: int | None = Field(None, ge=0, le=3650)
    due_date: date | None = None
    taxable_amount: Decimal | None = Field(None, ge=Decimal("0"))
    vat_rate: Decimal | None = Field(None, ge=Decimal("0"), le=Decimal("100"))
    otv_rate: Decimal | None = Field(None, ge=Decimal("0"), le=Decimal("100"))
    gross_amount: Decimal | None = Field(None, ge=Decimal("0"))
    linked_purchase_receipt_id: uuid.UUID | None = None
    lines: list[VoucherLineIn] | None = None

    @field_validator("supplier_invoice_no", mode="before")
    @classmethod
    def trim_supplier_invoice_no_opt(cls, v: object) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        return s or None


class VoucherEntryHeaderPatch(BaseModel):
    """Kayıtlı / iptal belgelerde seri, tarih, açıklama (ve isteğe bağlı yıl) düzeltmesi."""

    series_code: str | None = Field(None, max_length=4)
    fiscal_year: int | None = Field(None, ge=2000, le=2100)
    document_date: date | None = None
    document_time: time | None = None
    header_text: str | None = None

    @field_validator("series_code", mode="before")
    @classmethod
    def upper_series_opt(cls, v: object) -> str | None:
        if v is None:
            return None
        s = str(v).strip().upper()[:4]
        return s or None


class VoucherLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    line_no: int
    description: str | None
    vat_rate: Decimal | None
    amount_local: Decimal
    maturity_date: date | None


class VoucherEntryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    branch_id: uuid.UUID
    voucher_type: str
    status: str
    series_code: str
    document_number_10: str | None
    fiscal_year: int
    document_date: date
    document_time: time | None
    currency_code: str
    fx_rate: Decimal
    amount_local: Decimal
    partner_id: uuid.UUID | None
    counterparty_partner_id: uuid.UUID | None
    cash_journal_id: uuid.UUID | None
    bank_account_id: uuid.UUID | None
    counter_bank_account_id: uuid.UUID | None
    expense_settlement_type: str | None
    virman_from_bank: bool | None
    header_text: str | None
    cash_trans_type_num: str | None
    dc_indicator: str | None
    user_bank_company_code: str | None
    user_bank_bankcode: str | None
    user_bank_bank: str | None
    user_bank_branch: str | None
    user_bank_acc_num: str | None
    bank_counterparty_label: str | None
    supplier_invoice_no: str | None = None
    supplier_invoice_date: date | None = None
    supplier_invoice_doc_kind: str | None = None
    payment_term_days: int | None = None
    due_date: date | None = None
    taxable_amount: Decimal | None = None
    vat_rate: Decimal | None = None
    otv_rate: Decimal | None = None
    gross_amount: Decimal | None = None
    linked_purchase_receipt_id: uuid.UUID | None = None
    created_by: uuid.UUID | None
    created_by_display: str | None = Field(
        default=None,
        description="Oluşturan kullanıcı (tam ad veya e-posta kısayolu); API tarafından doldurulur.",
    )
    created_at: datetime
    updated_at: datetime
    lines: list[VoucherLineOut] = Field(default_factory=list)
