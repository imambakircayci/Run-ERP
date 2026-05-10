"""Üretim modülü API şemaları."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class ProductionOrderComponentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    line_number: int
    component_material_id: uuid.UUID
    component_material_number: str | None = None
    component_material_name: str | None = None
    required_quantity: Decimal
    issued_quantity: Decimal
    unit_of_measure_id: uuid.UUID
    scrap_rate: Decimal
    is_critical: bool
    note: str | None = None


class ProductionConfirmationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    production_order_id: uuid.UUID
    quantity: Decimal
    note: str | None = None
    created_by: uuid.UUID | None = None
    created_at: datetime


class ProductionOrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    order_no: str
    barcode_token: str
    source_type: str
    source_sales_order_id: uuid.UUID | None = None
    source_sales_order_line_id: uuid.UUID | None = None
    material_id: uuid.UUID
    material_number: str | None = None
    material_name: str | None = None
    bom_header_id_snapshot: uuid.UUID
    planned_quantity: Decimal
    confirmed_quantity: Decimal
    scrap_quantity: Decimal
    status: str
    priority: int
    target_date: date | None = None
    warehouse_id: uuid.UUID
    warehouse_name: str | None = None
    notes: str | None = None
    created_by: uuid.UUID | None = None
    released_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    components: list[ProductionOrderComponentResponse] = Field(default_factory=list)
    confirmations: list[ProductionConfirmationResponse] = Field(default_factory=list)


class ProductionOrderCreateManual(BaseModel):
    material_id: uuid.UUID
    planned_quantity: Decimal = Field(..., gt=0)
    target_date: date | None = None
    warehouse_id: uuid.UUID | None = None
    priority: int = 0
    notes: str | None = Field(None, max_length=2000)


class ProductionOrderConfirm(BaseModel):
    quantity: Decimal = Field(..., gt=0)
    note: str | None = Field(None, max_length=2000)


class ProductionBulkConfirm(BaseModel):
    order_ids: list[uuid.UUID] = Field(..., min_length=1)


class PlanFromSalesOrderResponse(BaseModel):
    created_order_ids: list[uuid.UUID]
    skipped_lines: list[str] = Field(default_factory=list)
