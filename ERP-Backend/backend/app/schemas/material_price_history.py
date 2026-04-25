import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field


class MaterialPriceHistoryCreate(BaseModel):
    effective_date: date
    unit_price: Annotated[Decimal, Field(ge=0)]
    currency: str = Field(default="TRY", max_length=3)
    source: str = Field(default="MANUAL", max_length=40)
    reference_id: uuid.UUID | None = None
    notes: str | None = None
    entry_kind: str = Field(default="manual_form", max_length=40)
    partner_id: uuid.UUID | None = None
    quantity: Decimal | None = None
    moving_average_unit_price: Decimal | None = None


class MaterialPriceHistoryResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID
    effective_date: date
    unit_price: Decimal
    currency: str
    source: str
    reference_id: uuid.UUID | None
    notes: str | None
    entry_kind: str
    partner_id: uuid.UUID | None = None
    quantity: Decimal | None = None
    moving_average_unit_price: Decimal | None = None
    created_by: uuid.UUID | None
    created_at: datetime

    model_config = {"from_attributes": True}
