"""Satış paketi (set / kit) Pydantic v2 şemaları."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field, field_validator

_ALLOWED_STATUS = {"draft", "active", "passive"}


def _normalize_status(v: str) -> str:
    s = (v or "").strip().lower()
    if s not in _ALLOWED_STATUS:
        raise ValueError(f"status şunlardan biri olmalı: {', '.join(sorted(_ALLOWED_STATUS))}")
    return s


class SalesPackageLineBase(BaseModel):
    line_no: int = Field(..., ge=1)
    material_id: uuid.UUID
    quantity: Decimal = Field(..., gt=0)
    uom_id: uuid.UUID
    unit_price: Decimal | None = Field(default=None, ge=0)
    discount_percent: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    is_mandatory: bool = True


class SalesPackageLineCreate(SalesPackageLineBase):
    pass


class SalesPackageLineRead(SalesPackageLineBase):
    id: uuid.UUID
    package_id: uuid.UUID
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SalesPackageBase(BaseModel):
    name: str = Field(..., max_length=200)
    name_auto_generated: bool = False
    name_template: str | None = Field(default=None, max_length=200)
    description: str | None = None
    status: str = Field(default="draft", max_length=20)
    currency_code: str = Field(default="TRY", max_length=3)
    base_price: Decimal | None = Field(default=None, ge=0)
    valid_from: date | None = None
    valid_to: date | None = None

    @field_validator("status")
    @classmethod
    def _status_ok(cls, v: str) -> str:
        return _normalize_status(v)


class SalesPackageCreate(SalesPackageBase):
    lines: list[SalesPackageLineCreate] = Field(default_factory=list)


class SalesPackageUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    name_auto_generated: bool | None = None
    name_template: str | None = Field(default=None, max_length=200)
    description: str | None = None
    status: str | None = Field(default=None, max_length=20)
    currency_code: str | None = Field(default=None, max_length=3)
    base_price: Decimal | None = Field(default=None, ge=0)
    valid_from: date | None = None
    valid_to: date | None = None
    lines: list[SalesPackageLineCreate] | None = None

    @field_validator("status")
    @classmethod
    def _status_ok(cls, v: str | None) -> str | None:
        if v is None:
            return v
        return _normalize_status(v)


class SalesPackageRead(SalesPackageBase):
    id: uuid.UUID
    package_no: str
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None = None
    updated_by: uuid.UUID | None = None
    lines: list[SalesPackageLineRead] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class SalesPackageListItem(BaseModel):
    """Liste sayfası için hafif şema."""

    id: uuid.UUID
    package_no: str
    name: str
    status: str
    line_count: int
    currency_code: str
    base_price: Decimal | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    updated_at: datetime


class SalesPackageAutoNameRequest(BaseModel):
    """Kaydetmeden otomatik isim önizleme isteği."""

    lines: list[SalesPackageLineCreate] = Field(default_factory=list)
