from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field, field_validator


class ExchangeRateRowResponse(BaseModel):
    rate_date: date
    currency_code: str
    rate_type: str
    unit: int
    value: Decimal
    source_url: str
    fetched_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = {"from_attributes": True}

    @field_validator("currency_code", mode="before")
    @classmethod
    def normalize_currency_code(cls, value: Any) -> str:
        return str(value or "").strip().upper()


class ExchangeRatePullRequest(BaseModel):
    date: date
    max_fallback_days: int = Field(default=7, ge=0, le=14)


class ExchangeRateListQuery(BaseModel):
    date: date
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    max_fallback_days: int = Field(default=7, ge=0, le=14)

    @field_validator("currency_code", mode="before")
    @classmethod
    def normalize_currency_code(cls, value: Any) -> str | None:
        if value is None:
            return None
        text = str(value).strip().upper()
        return text or None


class ExchangeRateDateResponse(BaseModel):
    requested_date: date
    resolved_date: date
    used_fallback: bool
    rates: list[ExchangeRateRowResponse]
