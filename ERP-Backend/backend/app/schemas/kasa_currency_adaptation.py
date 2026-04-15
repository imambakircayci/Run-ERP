"""Kasa para birimi uyarlaması (CRUD)."""

from __future__ import annotations

import uuid

from pydantic import BaseModel, Field


class KasaCurrencyAdaptationCreate(BaseModel):
    kasa_code: str = Field(..., min_length=1, max_length=10)
    company_code: str = Field(..., min_length=1, max_length=10)
    currency_seq: str = Field(..., min_length=1, max_length=4)
    account_number: str = Field(..., min_length=1, max_length=20)
    currency_label: str = Field(..., min_length=1, max_length=3)


class KasaCurrencyAdaptationUpdate(BaseModel):
    kasa_code: str | None = Field(None, max_length=10)
    company_code: str | None = Field(None, max_length=10)
    currency_seq: str | None = Field(None, max_length=4)
    account_number: str | None = Field(None, max_length=20)
    currency_label: str | None = Field(None, max_length=3)


class KasaCurrencyAdaptationResponse(BaseModel):
    id: uuid.UUID
    kasa_code: str
    company_code: str
    currency_seq: str
    account_number: str
    currency_label: str

    model_config = {"from_attributes": True}
