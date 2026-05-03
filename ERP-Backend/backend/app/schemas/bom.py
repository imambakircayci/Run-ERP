import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, field_validator


class BomLineInput(BaseModel):
    line_number: int = Field(..., ge=1)
    component_material_id: uuid.UUID
    quantity: Decimal = Field(..., gt=0)
    unit_of_measure_id: uuid.UUID
    scrap_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    is_critical: bool = False
    note: str | None = None
    unit_price_snapshot: Annotated[Decimal | None, Field(None, ge=0)] = None


class BomLineResponse(BaseModel):
    id: uuid.UUID
    bom_header_id: uuid.UUID
    line_number: int
    component_material_id: uuid.UUID
    quantity: Decimal
    unit_of_measure_id: uuid.UUID
    scrap_rate: Decimal
    is_critical: bool
    note: str | None
    unit_price_snapshot: Decimal | None = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class BomHeaderCreate(BaseModel):
    material_id: uuid.UUID
    bom_code: str = Field(..., max_length=40)
    name: str = Field(..., max_length=200)
    description: str | None = None
    revision_note: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    version: int = Field(default=1, ge=1)
    status: str = Field(default="DRAFT", max_length=20)
    base_quantity: Decimal = Field(default=Decimal("1"), gt=0)
    base_unit_id: uuid.UUID
    lines: list[BomLineInput] = Field(default_factory=list)

    @field_validator("status")
    @classmethod
    def status_ok(cls, v: str) -> str:
        allowed = {"DRAFT", "ACTIVE", "PASSIVE"}
        if v.upper() not in allowed:
            raise ValueError(f"status şunlardan biri olmalı: {', '.join(sorted(allowed))}")
        return v.upper()


class BomHeaderPatch(BaseModel):
    material_id: uuid.UUID | None = None
    name: str | None = Field(None, max_length=200)
    description: str | None = None
    revision_note: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    version: int | None = Field(None, ge=1)
    status: str | None = Field(None, max_length=20)
    base_quantity: Decimal | None = Field(None, gt=0)
    base_unit_id: uuid.UUID | None = None
    is_active: bool | None = None
    lines: list[BomLineInput] | None = None

    @field_validator("status")
    @classmethod
    def status_ok(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"DRAFT", "ACTIVE", "PASSIVE"}
        if v.upper() not in allowed:
            raise ValueError(f"status şunlardan biri olmalı: {', '.join(sorted(allowed))}")
        return v.upper()


class BomHeaderResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID
    bom_code: str
    name: str
    description: str | None
    revision_note: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    version: int
    status: str
    base_quantity: Decimal
    base_unit_id: uuid.UUID
    is_active: bool
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None
    lines: list[BomLineResponse] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class BomTreeNode(BaseModel):
    material_id: uuid.UUID
    material_number: str | None = None
    material_name: str | None = None
    quantity: Decimal
    unit_of_measure_id: uuid.UUID
    scrap_rate: Decimal
    line_number: int
    is_critical: bool = False
    unit_price_snapshot: Decimal | None = None
    children: list["BomTreeNode"] = Field(default_factory=list)


class BomRevisionEntryResponse(BaseModel):
    id: uuid.UUID
    bom_header_id: uuid.UUID
    version: int
    note: str | None
    created_by: uuid.UUID | None
    created_at: datetime

    model_config = {"from_attributes": True}


class BomStockCheckLine(BaseModel):
    material_id: uuid.UUID
    material_number: str | None = None
    material_name: str | None = None
    quantity_needed: Decimal
    available_quantity: Decimal
    sufficient: bool
    unit_of_measure_id: uuid.UUID


BomTreeNode.model_rebuild()


class BomProduceRequest(BaseModel):
    quantity: Decimal = Field(..., gt=0, description="Üretilecek mamul miktarı (BOM baz miktarına göre)")


class MovementTypeInfo(BaseModel):
    code: str
    label_tr: str
    stock_effect: int
    reversal_code: str | None
