import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field


class PurchaseReceiptLineCreate(BaseModel):
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Annotated[Decimal, Field(gt=0)]
    unit_price: Annotated[Decimal, Field(ge=0)]
    line_amount: Annotated[Decimal | None, Field(None, ge=0)] = None
    vat_rate_percent: Annotated[Decimal, Field(default=Decimal("0"), ge=0, le=100)]
    additional_tax_rate_percent: Annotated[Decimal, Field(default=Decimal("0"), ge=0, le=100)]
    purchase_order_line_id: uuid.UUID | None = None


class PurchaseReceiptCreate(BaseModel):
    partner_id: uuid.UUID | None = None
    receipt_date: date
    document_no: str | None = Field(None, max_length=64)
    reference_no: str | None = Field(None, max_length=128)
    currency_code: str = Field(default="TRY", max_length=3)
    warehouse_id: uuid.UUID | None = Field(None, description="Giriş deposu; boşsa merkez depo.")
    lines: list[PurchaseReceiptLineCreate] = Field(min_length=1)


class PurchaseReceiptLineResponse(BaseModel):
    id: uuid.UUID
    header_id: uuid.UUID
    line_no: int
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Decimal
    unit_price: Decimal
    line_amount: Decimal
    vat_rate_percent: Decimal
    additional_tax_rate_percent: Decimal
    purchase_order_line_id: uuid.UUID | None
    stock_movement_id: uuid.UUID | None

    model_config = {"from_attributes": True}


class PurchaseReceiptHeaderResponse(BaseModel):
    id: uuid.UUID
    partner_id: uuid.UUID | None
    receipt_date: date
    document_no: str | None
    reference_no: str | None
    status: str
    currency_code: str
    warehouse_id: uuid.UUID | None
    created_by: uuid.UUID | None
    posted_at: object | None
    created_at: object
    updated_at: object
    lines: list[PurchaseReceiptLineResponse] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class PurchaseOrderLineCreate(BaseModel):
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    ordered_quantity: Annotated[Decimal, Field(gt=0)]
    unit_price: Annotated[Decimal | None, Field(None, ge=0)] = None


class PurchaseOrderCreate(BaseModel):
    partner_id: uuid.UUID
    order_date: date
    document_no: str | None = Field(None, max_length=64)
    reference_no: str | None = Field(None, max_length=128)
    currency_code: str = Field(default="TRY", max_length=3)
    lines: list[PurchaseOrderLineCreate] = Field(min_length=1)


class PurchaseOrderLineResponse(BaseModel):
    id: uuid.UUID
    header_id: uuid.UUID
    line_no: int
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    ordered_quantity: Decimal
    unit_price: Decimal | None
    received_quantity: Decimal

    model_config = {"from_attributes": True}


class PurchaseOrderHeaderResponse(BaseModel):
    id: uuid.UUID
    partner_id: uuid.UUID
    order_date: date
    document_no: str | None
    reference_no: str | None
    status: str
    currency_code: str
    created_by: uuid.UUID | None
    created_at: object
    updated_at: object
    lines: list[PurchaseOrderLineResponse] = Field(default_factory=list)

    model_config = {"from_attributes": True}
