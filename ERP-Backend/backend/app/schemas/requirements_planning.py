"""İhtiyaç planlaması (MRP-lite) API şemaları."""

from __future__ import annotations

from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field


class RequirementsPlanningKpi(BaseModel):
    materials_tracked: int = Field(description="Planlamaya dahil malzeme sayısı")
    below_critical: int
    below_minimum: int
    with_purchase_suggestion: int
    suggested_quantity_total: Decimal
    estimated_value_try: Decimal


class RequirementsPlanningRow(BaseModel):
    material_id: UUID
    material_number: str
    material_name: str
    unit_code: str
    min_stock_level: Decimal
    max_stock_level: Decimal
    critical_stock_level: Decimal
    reorder_quantity: Decimal | None
    lead_time_days: int | None
    available_quantity: Decimal
    on_order_quantity: Decimal
    pipeline_requisition_quantity: Decimal
    projected_quantity: Decimal
    shortage_to_target: Decimal
    suggested_purchase_quantity: Decimal
    severity: str = Field(description="ok | warning | critical")
    reference_unit_price: Decimal
    estimated_line_value_try: Decimal


class RequirementsPlanningResponse(BaseModel):
    kpi: RequirementsPlanningKpi
    items: list[RequirementsPlanningRow]
    total_count: int
    warehouse_id: UUID | None = None
