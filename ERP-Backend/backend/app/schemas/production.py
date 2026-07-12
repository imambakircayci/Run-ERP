"""Üretim modülü API şemaları."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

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


class ProductionOrderUnitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    production_order_id: uuid.UUID
    unit_index: int
    quantity: Decimal
    barcode_value: str
    status: str
    confirmed_at: datetime | None = None
    confirmed_by: uuid.UUID | None = None
    note: str | None = None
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
    parent_production_order_id: uuid.UUID | None = None
    root_production_order_id: uuid.UUID | None = None
    production_level: int = 0
    sales_order_document_no_snapshot: str | None = None
    sales_order_line_no_snapshot: int | None = None
    sales_order_partner_code: str | None = None
    sales_order_partner_name: str | None = None
    components: list[ProductionOrderComponentResponse] = Field(default_factory=list)
    confirmations: list[ProductionConfirmationResponse] = Field(default_factory=list)
    units: list[ProductionOrderUnitResponse] = Field(default_factory=list)


class ProductionPlanNodeResponse(BaseModel):
    """Plan ağacı — kök ve alt emirler; mamul detayı `orders` listesinde."""

    order_id: uuid.UUID
    parent_production_order_id: uuid.UUID | None = None
    children_ids: list[uuid.UUID] = Field(default_factory=list)


class SalesOrderProductionPlanResponse(BaseModel):
    sales_order_id: uuid.UUID
    orders: list[ProductionOrderResponse]
    tree: list[ProductionPlanNodeResponse] = Field(default_factory=list)


class ProductionOrderCreateManual(BaseModel):
    material_id: uuid.UUID
    planned_quantity: Decimal = Field(..., gt=0)
    target_date: date | None = None
    warehouse_id: uuid.UUID | None = None
    priority: int = 0
    notes: str | None = Field(None, max_length=2000)
    source_sales_order_line_id: uuid.UUID | None = Field(
        default=None,
        description="Satış siparişi satırı (SH); verilirse emir SATIŞ siparişi kaynaklı ve belge/satır snapshot alınır.",
    )


class ProductionOrderConfirm(BaseModel):
    quantity: Decimal = Field(..., gt=0)
    scrap_quantity: Decimal = Field(default=Decimal("0"), ge=0, le=Decimal("99999999999999.9999"),
                                    description="Bu teyitte oluşan fire/ıskarta (iyi ürün dışı) miktarı.")
    note: str | None = Field(None, max_length=2000)
    unit_barcode: str | None = Field(None, max_length=80, description="Verilirse ilgili birim teyit edilir; quantity o birim miktarına ayarlanır.")


class ProductionConfirmUnitBody(BaseModel):
    unit_barcode: str = Field(..., min_length=2, max_length=80)
    note: str | None = Field(None, max_length=2000)


class ProductionBulkConfirm(BaseModel):
    order_ids: list[uuid.UUID] = Field(..., min_length=1)


class PlanFromSalesOrderResponse(BaseModel):
    created_order_ids: list[uuid.UUID]
    skipped_lines: list[str] = Field(default_factory=list)


class PlannedSalesProductionOrdersReleaseBody(BaseModel):
    order_ids: list[uuid.UUID] = Field(..., min_length=1)


class PlannedSalesProductionOrderReleaseFailure(BaseModel):
    order_id: uuid.UUID
    detail: str


class ComponentRequirementDetail(BaseModel):
    """Serbest bırakma sırasında BOM bileşeni için ihtiyaç ve yapılan aksiyon özeti."""

    component_material_id: uuid.UUID
    material_number: str | None = None
    material_name: str | None = None
    required_portion: Decimal
    available_stock: Decimal
    shortfall: Decimal
    action: Literal["child_production_order", "purchase_requisition", "covered", "skipped"] = "skipped"
    note: str | None = None


class ProductionOrderReleaseResult(BaseModel):
    released_order: ProductionOrderResponse
    created_production_order_ids: list[uuid.UUID] = Field(default_factory=list)
    created_purchase_requisition_ids: list[uuid.UUID] = Field(default_factory=list)
    skipped_lines: list[str] = Field(default_factory=list)
    requirements: list[ComponentRequirementDetail] = Field(default_factory=list)


class PlannedSalesProductionOrdersReleaseResponse(BaseModel):
    released: list[ProductionOrderReleaseResult] = Field(default_factory=list)
    failed: list[PlannedSalesProductionOrderReleaseFailure] = Field(default_factory=list)
