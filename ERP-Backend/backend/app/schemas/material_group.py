import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class MaterialGroupCreate(BaseModel):
    code: str = Field(..., max_length=20)
    name: str = Field(..., max_length=200)
    parent_id: uuid.UUID | None = None
    is_active: bool = True


class MaterialGroupPatch(BaseModel):
    name: str | None = Field(None, max_length=200)
    parent_id: uuid.UUID | None = None
    is_active: bool | None = None


class MaterialGroupResponse(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    parent_id: uuid.UUID | None
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
