"""POS terminal/defter — request/response şemaları."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

CommissionType = Literal["rate", "fixed"]


class PosTerminalBase(BaseModel):
    code: str = Field(..., min_length=1, max_length=32)
    name: str = Field(..., min_length=1, max_length=255)
    bank_name: str | None = Field(None, max_length=128)
    terminal_no: str | None = Field(None, max_length=32)
    branch_id: UUID
    settlement_bank_account_id: UUID | None = None
    commission_type: CommissionType = "rate"
    commission_rate: Decimal = Field(Decimal("0"), ge=0)
    commission_fixed: Decimal = Field(Decimal("0"), ge=0)
    settlement_days: int = Field(1, ge=0, le=90)
    currency_code: str = Field("TRY", min_length=3, max_length=3)
    is_active: bool = True
    note: str | None = Field(None, max_length=512)

    @field_validator("currency_code")
    @classmethod
    def _upper_currency(cls, v: str) -> str:
        return (v or "TRY").upper()


class PosTerminalCreate(PosTerminalBase):
    pass


class PosTerminalPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=255)
    bank_name: str | None = Field(None, max_length=128)
    terminal_no: str | None = Field(None, max_length=32)
    branch_id: UUID | None = None
    settlement_bank_account_id: UUID | None = None
    commission_type: CommissionType | None = None
    commission_rate: Decimal | None = Field(None, ge=0)
    commission_fixed: Decimal | None = Field(None, ge=0)
    settlement_days: int | None = Field(None, ge=0, le=90)
    currency_code: str | None = Field(None, min_length=3, max_length=3)
    is_active: bool | None = None
    note: str | None = Field(None, max_length=512)


class PosTerminalResponse(PosTerminalBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    created_at: datetime
    updated_at: datetime


# ---------------- POS receipt ----------------


class PosReceiptCreate(BaseModel):
    """POS tahsilat fişi — bürüt tutar girilir, komisyon POS tanımından hesaplanır.

    Sistem iki voucher üretir (atomik):
      1) Bürüt tutarı settlement bank hesabına giriş (CASH_RECEIPT, dc='A')
      2) Komisyon gideri (EXPENSE, dc='B', expense_settlement_type='BANK')

    `auto_settle=False` ise sadece tahsilat voucher'ı yazılır, komisyon
    voucher'ı oluşturulmaz (komisyon manuel yansıtılır).
    """

    pos_terminal_id: UUID
    partner_id: UUID | None = None
    gross_amount: Decimal = Field(..., gt=0, description="POS'tan tahsil edilen bürüt tutar")
    document_date: date
    value_date: date | None = Field(
        None,
        description="Valör (settlement) tarihi. Boşsa POS tanımındaki settlement_days üzerinden hesaplanır.",
    )
    header_text: str | None = Field(None, max_length=512)
    auto_settle: bool = True
    """True (varsayılan): komisyon EXPENSE voucher'ı hemen yazılır + receipt aktarılmış sayılır.
    False: receipt 'BEKLEYEN' olarak işaretlenir; ileride 'POST /pos/movements/{id}/settle'
    ile aktarılır."""
    override_commission: Decimal | None = Field(
        None,
        ge=0,
        description="POS tanımındaki komisyonu geçici olarak ezme — boşsa tanımdan hesaplanır.",
    )


class PosReceiptResponse(BaseModel):
    receipt_voucher_id: UUID
    commission_voucher_id: UUID | None
    pos_terminal_id: UUID
    gross_amount: Decimal
    commission_amount: Decimal
    net_amount: Decimal
    value_date: date | None = None
    status: Literal["BEKLEYEN", "AKTARILDI"] = "AKTARILDI"


class PosSettleRequest(BaseModel):
    """POS receipt'i bankaya transfer et — komisyon voucher'ı yaz, BEKLEYEN marker'ı kaldır."""

    settle_date: date | None = Field(
        None,
        description="Komisyon voucher'ının belge tarihi; boşsa bugünün tarihi kullanılır.",
    )
    override_commission: Decimal | None = Field(
        None,
        ge=0,
        description="Komisyon ezme — boşsa POS tanımından/receipt'ten hesaplanır.",
    )
