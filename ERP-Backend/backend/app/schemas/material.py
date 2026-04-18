import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.inventory_constants import MaterialType, ProcurementType
from app.core.turkey_vat_rates import normalize_and_validate_kdv_rate


class MaterialCreate(BaseModel):
    material_number: str = Field(..., max_length=40)
    name: str = Field(..., max_length=200)
    short_name: str | None = Field(None, max_length=50)
    description: str | None = None
    material_type: str = Field(..., max_length=40)
    material_group_id: uuid.UUID | None = None
    procurement_type: str = Field(..., max_length=40)

    base_unit_of_measure_id: uuid.UUID
    purchase_unit_of_measure_id: uuid.UUID | None = None
    sales_unit_of_measure_id: uuid.UUID | None = None
    stock_unit_of_measure_id: uuid.UUID | None = None

    purchase_price: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    sales_price: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    currency: str = Field(default="TRY", max_length=3)
    brand: str | None = Field(None, max_length=120)
    vat_rate: Annotated[Decimal, Field(default=Decimal("20"))] = Decimal("20")
    purchase_vat_rate: Annotated[Decimal | None, Field(None)] = None
    sales_vat_rate: Annotated[Decimal | None, Field(None)] = None
    special_consumption_tax_rate: Annotated[Decimal, Field(default=Decimal("0"))] = Decimal("0")
    withholding_tax_code: str | None = Field(None, max_length=10)

    stock_management_enabled: bool = True
    batch_tracking_enabled: bool = False
    serial_tracking_enabled: bool = False
    allow_negative_stock: bool = False
    min_stock_level: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    max_stock_level: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    critical_stock_level: Annotated[Decimal, Field(default=Decimal("0"), ge=0)] = Decimal("0")
    reorder_quantity: Annotated[Decimal | None, Field(None, ge=0)] = None
    lead_time_days: int | None = Field(None, ge=0)

    gtin: str | None = Field(None, max_length=14)
    gl_account_code: str | None = Field(None, max_length=20)
    is_active: bool = True

    bundle_type: str | None = None

    legacy_material_number: str | None = Field(None, max_length=50)
    source_system: str | None = Field(None, max_length=50)
    migration_notes: str | None = None
    all_branches: bool = False
    branch_ids: list[uuid.UUID] = Field(default_factory=list)
    default_warehouse_id: uuid.UUID | None = None

    @field_validator("bundle_type")
    @classmethod
    def validate_bundle_type_create(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"DYNAMIC", "STATIC"}
        if v.upper() not in allowed:
            raise ValueError(f"bundle_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))} veya null")
        return v.upper()

    @field_validator("material_type")
    @classmethod
    def validate_material_type(cls, v: str) -> str:
        allowed = {
            MaterialType.RAW_MATERIAL,
            MaterialType.SEMI_FINISHED,
            MaterialType.FINISHED_GOOD,
            MaterialType.TRADING_GOOD,
            MaterialType.SERVICE,
        }
        if v not in allowed:
            raise ValueError(
                f"material_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}",
            )
        return v

    @field_validator("procurement_type")
    @classmethod
    def validate_procurement_type(cls, v: str) -> str:
        allowed = {
            ProcurementType.PURCHASE,
            ProcurementType.PRODUCTION,
            ProcurementType.BOTH,
            ProcurementType.NONE,
        }
        if v not in allowed:
            raise ValueError(
                f"procurement_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}",
            )
        return v

    @field_validator("vat_rate")
    @classmethod
    def validate_vat_rate_create(cls, v: Decimal) -> Decimal:
        return normalize_and_validate_kdv_rate(v)

    @field_validator("purchase_vat_rate", "sales_vat_rate")
    @classmethod
    def validate_split_vat_rate_create(cls, v: Decimal | None) -> Decimal | None:
        if v is None:
            return v
        return normalize_and_validate_kdv_rate(v)

    @model_validator(mode="after")
    def validate_branch_scope_create(cls, data: "MaterialCreate") -> "MaterialCreate":
        if data.all_branches and data.branch_ids:
            raise ValueError("Tüm şubeler seçiliyken branch_ids gönderilmemelidir.")
        return data


class MaterialPatch(BaseModel):
    name: str | None = Field(None, max_length=200)
    short_name: str | None = Field(None, max_length=50)
    description: str | None = None
    material_group_id: uuid.UUID | None = None
    procurement_type: str | None = Field(None, max_length=40)
    purchase_unit_of_measure_id: uuid.UUID | None = None
    sales_unit_of_measure_id: uuid.UUID | None = None
    stock_unit_of_measure_id: uuid.UUID | None = None
    purchase_price: Annotated[Decimal | None, Field(None, ge=0)] = None
    sales_price: Annotated[Decimal | None, Field(None, ge=0)] = None
    currency: str | None = Field(None, max_length=3)
    brand: str | None = Field(None, max_length=120)
    vat_rate: Decimal | None = None
    purchase_vat_rate: Decimal | None = None
    sales_vat_rate: Decimal | None = None
    special_consumption_tax_rate: Decimal | None = None
    withholding_tax_code: str | None = Field(None, max_length=10)
    stock_management_enabled: bool | None = None
    batch_tracking_enabled: bool | None = None
    serial_tracking_enabled: bool | None = None
    allow_negative_stock: bool | None = None
    min_stock_level: Annotated[Decimal | None, Field(None, ge=0)] = None
    max_stock_level: Annotated[Decimal | None, Field(None, ge=0)] = None
    critical_stock_level: Annotated[Decimal | None, Field(None, ge=0)] = None
    reorder_quantity: Annotated[Decimal | None, Field(None, ge=0)] = None
    lead_time_days: int | None = Field(None, ge=0)
    gtin: str | None = Field(None, max_length=14)
    gl_account_code: str | None = Field(None, max_length=20)
    is_active: bool | None = None
    bundle_type: str | None = None
    legacy_material_number: str | None = Field(None, max_length=50)
    source_system: str | None = Field(None, max_length=50)
    migration_notes: str | None = None
    all_branches: bool | None = None
    branch_ids: list[uuid.UUID] | None = None
    default_warehouse_id: uuid.UUID | None = None

    @field_validator("bundle_type")
    @classmethod
    def validate_bundle_type_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"DYNAMIC", "STATIC"}
        if v.upper() not in allowed:
            raise ValueError(f"bundle_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))} veya null")
        return v.upper()

    @field_validator("procurement_type")
    @classmethod
    def validate_procurement_type_patch(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {
            ProcurementType.PURCHASE,
            ProcurementType.PRODUCTION,
            ProcurementType.BOTH,
            ProcurementType.NONE,
        }
        if v not in allowed:
            raise ValueError(
                f"procurement_type şu değerlerden biri olmalı: {', '.join(sorted(allowed))}",
            )
        return v

    @field_validator("vat_rate", "purchase_vat_rate", "sales_vat_rate")
    @classmethod
    def validate_vat_rate_patch(cls, v: Decimal | None) -> Decimal | None:
        if v is None:
            return v
        return normalize_and_validate_kdv_rate(v)

    @model_validator(mode="after")
    def validate_branch_scope_patch(cls, data: "MaterialPatch") -> "MaterialPatch":
        if data.all_branches is True and data.branch_ids:
            raise ValueError("Tüm şubeler seçiliyken branch_ids gönderilmemelidir.")
        return data


class MaterialMovementAnalytics(BaseModel):
    """Stok hareketlerinden türetilen salt okunur miktar özetleri (101 / 601)."""

    last_purchase_quantity: Decimal | None = None
    average_purchase_quantity: Decimal | None = None
    purchase_receipt_movement_count: int = 0
    last_sales_quantity: Decimal | None = None
    average_sales_quantity: Decimal | None = None
    sales_delivery_movement_count: int = 0


class MaterialResponse(BaseModel):
    id: uuid.UUID
    material_number: str
    name: str
    short_name: str | None
    description: str | None
    material_type: str
    material_group_id: uuid.UUID | None
    procurement_type: str
    base_unit_of_measure_id: uuid.UUID
    purchase_unit_of_measure_id: uuid.UUID | None
    sales_unit_of_measure_id: uuid.UUID | None
    stock_unit_of_measure_id: uuid.UUID | None
    purchase_price: Decimal
    sales_price: Decimal
    last_purchase_unit_price: Decimal | None = None
    last_purchase_at: datetime | None = None
    average_purchase_unit_price: Decimal | None = None
    currency: str
    brand: str | None
    vat_rate: Decimal
    purchase_vat_rate: Decimal | None
    sales_vat_rate: Decimal | None
    special_consumption_tax_rate: Decimal
    withholding_tax_code: str | None
    stock_management_enabled: bool
    batch_tracking_enabled: bool
    serial_tracking_enabled: bool
    allow_negative_stock: bool
    min_stock_level: Decimal
    max_stock_level: Decimal
    critical_stock_level: Decimal
    reorder_quantity: Decimal | None
    lead_time_days: int | None
    gtin: str | None
    gl_account_code: str | None
    is_active: bool
    bundle_type: str | None
    legacy_material_number: str | None
    source_system: str | None
    migration_notes: str | None
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None
    movement_analytics: MaterialMovementAnalytics | None = None
    all_branches: bool = False
    branch_ids: list[uuid.UUID] = Field(default_factory=list)
    default_warehouse_id: uuid.UUID | None = None

    model_config = {"from_attributes": True}