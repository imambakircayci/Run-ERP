"""Sipariş bazlı ihtiyaç planlama şemaları."""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class SalesRequirementPlanLineResponse(BaseModel):
    id: uuid.UUID
    bucket: Literal["PURCHASE", "PRODUCTION"]
    sales_order_line_id: uuid.UUID
    material_id: uuid.UUID
    material_number: str | None = None
    material_name: str | None = None

    order_qty_snapshot: Decimal
    on_hand_qty: Decimal
    requirement_qty: Decimal
    min_order_qty: Decimal | None = None
    suggested_qty: Decimal | None = None
    purchase_qty: Decimal | None = None
    supplier_partner_id: uuid.UUID | None = None

    sales_order_line_no: int | None = Field(None, description="Üst sipariş satır numarası (UI gruplama).")


class SalesRequirementPlanDetailResponse(BaseModel):
    header_id: uuid.UUID
    sales_order_id: uuid.UUID
    status: str
    warehouse_id: uuid.UUID | None = None

    procurement_requisition_ids: list[str] = Field(default_factory=list)
    lines_purchase: list[SalesRequirementPlanLineResponse]
    lines_production: list[SalesRequirementPlanLineResponse]


class SalesRequirementPlanLinePatchItem(BaseModel):
    line_id: uuid.UUID
    purchase_qty: Decimal = Field(description="Salt satın alma satırları için pozitif sipariş miktarı.")


class SalesRequirementPlanLinesPatch(BaseModel):
    lines: list[SalesRequirementPlanLinePatchItem] = Field(min_length=1)


class SalesRequirementPlanApproveResponse(BaseModel):
    header_id: uuid.UUID
    status: str
    procurement_requisition_ids: list[str] = Field(default_factory=list)
    production_plan_created_ids: list[str] = Field(default_factory=list)
