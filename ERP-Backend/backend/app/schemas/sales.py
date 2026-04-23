"""Satış siparişi, teslimat, fatura ve ayar şemaları."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class SalesSettingsResponse(BaseModel):
    id: uuid.UUID
    show_package_components_on_order_screen: bool
    show_package_components_on_order_output: bool
    show_package_components_on_invoice: bool
    allow_package_component_price_edit: bool
    allow_cumulative_package_price_edit: bool
    updated_at: datetime | None = None

    model_config = {"from_attributes": True}


class SalesSettingsPatch(BaseModel):
    show_package_components_on_order_screen: bool | None = None
    show_package_components_on_order_output: bool | None = None
    show_package_components_on_invoice: bool | None = None
    allow_package_component_price_edit: bool | None = None
    allow_cumulative_package_price_edit: bool | None = None


class SalesOrderLineInput(BaseModel):
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Decimal = Field(gt=0)
    unit_price: Decimal | None = None
    line_discount_percent: Decimal | None = None
    line_discount_amount: Decimal | None = None
    vat_rate: Decimal | None = None
    otv_rate: Decimal | None = None


class SalesOrderCreate(BaseModel):
    partner_id: uuid.UUID
    order_date: date
    due_date: date | None = None
    document_no: str | None = None
    reference_no: str | None = None
    currency_code: str = "TRY"
    exchange_rate: Decimal | None = None
    exchange_rate_date: date | None = None
    delivery_note_policy: Literal["REQUIRED", "NOT_USED"]
    warehouse_id: uuid.UUID | None = None
    header_discount_type: Literal["none", "percent", "amount"] = "none"
    header_discount_value: Decimal | None = None
    notes: str | None = None
    lines: list[SalesOrderLineInput]

    @field_validator("currency_code", mode="before")
    @classmethod
    def normalize_currency_try(cls, v: object) -> str:
        if v is None:
            return "TRY"
        s = str(v).strip().upper()[:3]
        if s == "TL":
            return "TRY"
        return s


class SalesOrderCreateFromQuote(SalesOrderCreate):
    quote_reference: str = Field(..., min_length=1, max_length=100)
    quote_date: date


class SalesOrderLineResponse(BaseModel):
    id: uuid.UUID
    header_id: uuid.UUID
    line_no: int
    parent_line_id: uuid.UUID | None
    line_kind: str
    material_id: uuid.UUID
    material_number_snapshot: str | None
    material_name_snapshot: str | None
    material_type_snapshot: str | None
    unit_of_measure_id: uuid.UUID
    quantity: Decimal
    unit_price: Decimal | None
    line_discount_percent: Decimal | None
    line_discount_amount: Decimal | None
    vat_rate: Decimal
    otv_rate: Decimal
    bom_header_id_snapshot: uuid.UUID | None
    delivered_quantity: Decimal
    invoiced_quantity: Decimal
    description_snapshot: str | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SalesOrderHeaderResponse(BaseModel):
    id: uuid.UUID
    partner_id: uuid.UUID
    order_date: date
    due_date: date | None
    document_no: str | None
    reference_no: str | None
    status: str
    currency_code: str
    exchange_rate: Decimal | None = None
    exchange_rate_date: date | None = None
    quote_reference: str | None = None
    quote_date: date | None = None
    delivery_note_policy: str
    warehouse_id: uuid.UUID | None
    header_discount_type: str
    header_discount_value: Decimal | None
    show_package_components_on_order_screen: bool
    show_package_components_on_order_output: bool
    show_package_components_on_invoice: bool
    allow_package_component_price_edit: bool
    allow_cumulative_package_price_edit: bool
    notes: str | None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    lines: list[SalesOrderLineResponse]

    model_config = {"from_attributes": True}


class SalesDeliveryLineInput(BaseModel):
    sales_order_line_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class SalesDeliveryCreate(BaseModel):
    sales_order_id: uuid.UUID
    delivery_date: date
    document_no: str | None = None
    note: str | None = None
    ship_to_address_snapshot: str | None = None
    warehouse_id: uuid.UUID | None = None
    lines: list[SalesDeliveryLineInput]


class SalesDeliveryLineResponse(BaseModel):
    id: uuid.UUID
    header_id: uuid.UUID
    sales_order_line_id: uuid.UUID
    quantity: Decimal
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SalesDeliveryHeaderResponse(BaseModel):
    id: uuid.UUID
    sales_order_id: uuid.UUID
    delivery_date: date
    document_no: str | None
    status: str
    note: str | None
    ship_to_address_snapshot: str | None
    warehouse_id: uuid.UUID | None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    lines: list[SalesDeliveryLineResponse]

    model_config = {"from_attributes": True}


class SalesInvoiceLineInput(BaseModel):
    sales_order_line_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class SalesInvoiceCreate(BaseModel):
    sales_order_id: uuid.UUID
    sales_delivery_id: uuid.UUID | None = None
    invoice_date: date
    document_no: str | None = None
    note: str | None = None
    ship_to_address_snapshot: str | None = None
    billing_address_snapshot: str | None = None
    warehouse_id: uuid.UUID | None = None
    lines: list[SalesInvoiceLineInput]


class SalesInvoiceLineResponse(BaseModel):
    id: uuid.UUID
    header_id: uuid.UUID
    sales_order_line_id: uuid.UUID
    quantity: Decimal
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SalesInvoiceHeaderResponse(BaseModel):
    id: uuid.UUID
    sales_order_id: uuid.UUID
    sales_delivery_id: uuid.UUID | None
    invoice_date: date
    document_no: str | None
    status: str
    note: str | None
    ship_to_address_snapshot: str | None
    billing_address_snapshot: str | None
    warehouse_id: uuid.UUID | None
    e_invoice_uuid: str | None = None
    e_invoice_status: str | None = None
    e_invoice_sent_at: datetime | None = None
    e_invoice_response_at: datetime | None = None
    e_invoice_response_code: str | None = None
    e_invoice_response_note: str | None = None
    e_invoice_type: str | None = None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    lines: list[SalesInvoiceLineResponse]

    model_config = {"from_attributes": True}


class SalesOrderFlowSummaryItem(BaseModel):
    """Sipariş satırı için teklif→sipariş→teslimat→fatura→e-fatura akış özeti (liste ekranı)."""

    id: uuid.UUID
    partner_id: uuid.UUID
    order_date: date
    due_date: date | None = None
    document_no: str | None = None
    reference_no: str | None = None
    status: str
    currency_code: str
    quote_reference: str | None = None
    quote_date: date | None = None
    created_at: datetime
    updated_at: datetime

    delivery_ratio: float = Field(ge=0.0, le=1.0, description="Satır bazlı teslim / sipariş miktarı oranı")
    invoice_ratio: float = Field(ge=0.0, le=1.0, description="Satır bazlı faturalanan / sipariş miktarı oranı")
    posted_delivery_count: int = Field(ge=0)
    posted_invoice_count: int = Field(ge=0)

    teklif_step: Literal["linked", "none"]
    siparis_step: Literal["draft", "active", "cancelled"]
    teslimat_step: Literal["pending", "partial", "done", "not_applicable"]
    fatura_step: Literal["pending", "partial", "done", "not_applicable"]
    efatura_step: Literal["pending", "partial", "done", "not_applicable"]

    e_invoice_status: str | None = None
    e_invoice_sent_at: datetime | None = None
    e_invoice_uuid: str | None = None
    latest_posted_invoice_id: uuid.UUID | None = None
