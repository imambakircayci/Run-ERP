import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field


class MaterialSupplierCreate(BaseModel):
    partner_id: uuid.UUID
    is_preferred: bool = False
    supplier_material_code: str | None = Field(None, max_length=40)
    supplier_lead_time_days: int | None = Field(None, ge=0)
    min_order_quantity: Decimal | None = Field(None, ge=0)
    supplier_price: Decimal | None = Field(None, ge=0)
    currency: str = Field(default="TRY", max_length=3)
    note: str | None = None


class MaterialSupplierPatch(BaseModel):
    is_preferred: bool | None = None
    supplier_material_code: str | None = Field(None, max_length=40)
    supplier_lead_time_days: int | None = Field(None, ge=0)
    min_order_quantity: Decimal | None = Field(None, ge=0)
    supplier_price: Decimal | None = Field(None, ge=0)
    currency: str | None = Field(None, max_length=3)
    note: str | None = None


class MaterialSupplierResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID
    partner_id: uuid.UUID
    is_preferred: bool
    supplier_material_code: str | None
    supplier_lead_time_days: int | None
    min_order_quantity: Decimal | None
    supplier_price: Decimal | None
    currency: str
    note: str | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
