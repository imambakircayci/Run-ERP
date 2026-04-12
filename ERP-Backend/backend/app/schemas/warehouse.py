import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class WarehouseCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=32)
    name: str = Field(..., min_length=1, max_length=255)
    branch_id: uuid.UUID | None = None
    address: str | None = Field(None, max_length=2000)
    sort_order: int = 0


class WarehouseUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=255)
    is_active: bool | None = None
    branch_id: uuid.UUID | None = None
    address: str | None = Field(None, max_length=2000)
    sort_order: int | None = None


class WarehouseResponse(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    is_active: bool
    is_default: bool
    branch_id: uuid.UUID | None
    address: str | None
    sort_order: int
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class TenantStockSettingsResponse(BaseModel):
    stock_multi_warehouse_enabled: bool


class TenantStockSettingsUpdate(BaseModel):
    stock_multi_warehouse_enabled: bool
