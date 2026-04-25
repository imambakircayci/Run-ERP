import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class MaterialCustomerCreate(BaseModel):
    partner_id: uuid.UUID
    customer_material_code: str = Field(..., max_length=60)
    customer_material_name: str | None = Field(None, max_length=200)
    notes: str | None = None


class MaterialCustomerResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID
    partner_id: uuid.UUID
    customer_material_code: str
    customer_material_name: str | None
    notes: str | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
