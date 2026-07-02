"""İş merkezi + sonlu-kapasite çizelgeleme şemaları (ÜR-7)."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class WorkCenterCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=40)
    name: str = Field(..., min_length=1, max_length=200)
    daily_capacity: Decimal = Field(..., gt=0, le=Decimal("99999999999999.9999"))
    description: str | None = None
    is_active: bool = True


class WorkCenterUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)
    daily_capacity: Decimal | None = Field(None, gt=0, le=Decimal("99999999999999.9999"))
    description: str | None = None
    is_active: bool | None = None


class WorkCenterResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name: str
    daily_capacity: Decimal
    description: str | None = None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class ProductionScheduleRequest(BaseModel):
    work_center_id: uuid.UUID
    start_date: date


class ProductionScheduleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    production_order_id: uuid.UUID
    work_center_id: uuid.UUID
    scheduled_start: date
    scheduled_end: date
    planned_load: Decimal


class WorkCenterLoadDay(BaseModel):
    day: date
    load: Decimal
    capacity: Decimal
    available: Decimal


class WorkCenterLoadResponse(BaseModel):
    work_center_id: uuid.UUID
    daily_capacity: Decimal
    days: list[WorkCenterLoadDay]
