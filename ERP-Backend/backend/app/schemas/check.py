"""Çek (cek) — request/response şemaları.

Status transitions:
    portfoy → ibrazda  (deposit_bank, deposit_date zorunlu)
    ibrazda → tahsil   (collected_date zorunlu)
    ibrazda → karsiliksiz (protested, partial_paid opsiyonel)
    portfoy → ciro     (endorsed_to zorunlu; sadece type='alinan')
"""

from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

CheckType = Literal["alinan", "verilen"]
CheckStatus = Literal["portfoy", "ibrazda", "tahsil", "karsiliksiz", "ciro"]


class CheckBase(BaseModel):
    """Çek ortak alanları (create + response)."""

    code: str = Field(..., min_length=1, max_length=32)
    type: CheckType
    partner_id: UUID | None = None
    drawer: str = Field(..., min_length=1, max_length=255)
    bank: str = Field(..., min_length=1, max_length=16)
    branch: str | None = Field(None, max_length=128)
    account: str | None = Field(None, max_length=64)
    no: str = Field(..., min_length=1, max_length=32)
    issue_date: date
    due_date: date
    amount: Decimal = Field(..., gt=0)
    currency_code: str = Field("TRY", min_length=3, max_length=3)
    note: str | None = None
    payee: str | None = Field(None, max_length=255)

    @field_validator("currency_code")
    @classmethod
    def _upper_currency(cls, v: str) -> str:
        return (v or "TRY").upper()


class CheckCreate(CheckBase):
    """Yeni çek oluşturma — status portfoy ile başlar (override edilemez)."""


class CheckPatch(BaseModel):
    """Genel alan güncelleme (status hariç). Status için ayrı endpoint kullanılır."""

    drawer: str | None = Field(None, min_length=1, max_length=255)
    bank: str | None = Field(None, min_length=1, max_length=16)
    branch: str | None = None
    account: str | None = None
    no: str | None = None
    issue_date: date | None = None
    due_date: date | None = None
    amount: Decimal | None = Field(None, gt=0)
    currency_code: str | None = Field(None, min_length=3, max_length=3)
    note: str | None = None
    payee: str | None = None
    partner_id: UUID | None = None


class CheckDeposit(BaseModel):
    """portfoy → ibrazda — bankaya ibraz."""

    deposit_bank: str = Field(..., min_length=1, max_length=16)
    deposit_date: date


class CheckCollect(BaseModel):
    """ibrazda → tahsil — tahsilat onayı."""

    collected_date: date


class CheckBounce(BaseModel):
    """ibrazda → karsiliksiz — karşılıksız çıktı."""

    protested: bool = False
    partial_paid: Decimal = Field(Decimal("0"), ge=0)
    note: str | None = None


class CheckEndorse(BaseModel):
    """portfoy → ciro — başka tarafa devir (yalnız alinan)."""

    endorsed_to: str = Field(..., min_length=1, max_length=255)


class CheckResponse(CheckBase):
    """Çek detay yanıtı (DB'den geri okunmuş)."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: CheckStatus
    deposit_bank: str | None = None
    deposit_date: date | None = None
    collected_date: date | None = None
    protested: bool = False
    partial_paid: Decimal = Decimal("0")
    endorsed_to: str | None = None
