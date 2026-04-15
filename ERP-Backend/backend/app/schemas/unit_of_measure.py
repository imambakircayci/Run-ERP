import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class UnitOfMeasureCreate(BaseModel):
    code: str = Field(..., max_length=10)
    name: str = Field(..., max_length=100)
    international_code: str | None = Field(None, max_length=10)
    is_active: bool = True


class UnitOfMeasurePatch(BaseModel):
    name: str | None = Field(None, max_length=100)
    international_code: str | None = Field(None, max_length=10)
    is_active: bool | None = None


class UnitOfMeasureResponse(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    international_code: str | None
    is_active: bool
    is_system: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
