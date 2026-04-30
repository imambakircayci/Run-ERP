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


class SalesOrderUpdate(SalesOrderCreate):
    """Taslak siparişi güncelleme payload'ı."""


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
    # Sipariş kalıcı silinebilir mi (fatura yok; teslim/fatura miktarı yok; post irsaliye yok).
    hard_delete_allowed: bool = False

    model_config = {"from_attributes": True}


class SalesDeliveryLineInput(BaseModel):
    sales_order_line_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class SalesDeliveryCreate(BaseModel):
    sales_order_id: uuid.UUID
    delivery_date: date
    document_no: str | None = None
    reference_no: str | None = None
    note: str | None = None
    ship_to_address_snapshot: str | None = None
    warehouse_id: uuid.UUID | None = None
    transport_method: str | None = None
    driver_name: str | None = None
    driver_phone: str | None = None
    vehicle_plate: str | None = None
    vehicle_type: str | None = None
    package_count: Decimal | None = Field(default=None, ge=0)
    gross_weight_kg: Decimal | None = Field(default=None, ge=0)
    volume_m3: Decimal | None = Field(default=None, ge=0)
    lines: list[SalesDeliveryLineInput]


class SalesDeliveryPatch(BaseModel):
    """Faturalanmamış teslimat başlık alanları (stok / satır miktarı değişmez)."""

    delivery_date: date | None = None
    document_no: str | None = None
    reference_no: str | None = None
    note: str | None = None
    ship_to_address_snapshot: str | None = None
    transport_method: str | None = None
    driver_name: str | None = None
    driver_phone: str | None = None
    vehicle_plate: str | None = None
    vehicle_type: str | None = None
    package_count: Decimal | None = Field(default=None, ge=0)
    gross_weight_kg: Decimal | None = Field(default=None, ge=0)
    volume_m3: Decimal | None = Field(default=None, ge=0)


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
    reference_no: str | None = None
    status: str
    note: str | None
    ship_to_address_snapshot: str | None
    transport_method: str | None = None
    driver_name: str | None = None
    driver_phone: str | None = None
    vehicle_plate: str | None = None
    vehicle_type: str | None = None
    package_count: Decimal | None = None
    gross_weight_kg: Decimal | None = None
    volume_m3: Decimal | None = None
    warehouse_id: uuid.UUID | None
    created_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    lines: list[SalesDeliveryLineResponse]

    model_config = {"from_attributes": True}


class SalesDeliveryListItem(BaseModel):
    """Teslimat belge listesi satırı (özet)."""

    id: uuid.UUID
    sales_order_id: uuid.UUID
    partner_id: uuid.UUID
    order_document_no: str | None
    order_reference_no: str | None
    delivery_date: date
    document_no: str | None
    reference_no: str | None = None
    transport_method: str | None = None
    status: str
    warehouse_id: uuid.UUID | None
    delivered_line_count: int = Field(ge=0)
    delivered_total_qty: Decimal = Field(ge=0)
    linked_invoice_count: int = Field(ge=0)
    linked_posted_invoice_ids: list[uuid.UUID] = Field(
        default_factory=list,
        description="Bu teslimata bağlı fatura kimlikleri (linked_invoice_count ile aynı küme, UUID string sıralı)",
    )
    uninvoiced_open_total_qty: Decimal = Field(ge=0, description="Satır bazlı üst sınır toplamı (UI göstergesi)")


class SalesDeliveryDetailResponse(SalesDeliveryHeaderResponse):
    partner_id: uuid.UUID
    order_document_no: str | None
    order_reference_no: str | None
    delivered_total_qty: Decimal = Field(ge=0)
    linked_invoice_count: int = Field(ge=0)
    uninvoiced_open_total_qty: Decimal = Field(ge=0)


class SalesInvoiceLineInput(BaseModel):
    sales_order_line_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class SalesInvoiceCreate(BaseModel):
    sales_order_id: uuid.UUID
    sales_delivery_id: uuid.UUID | None = None
    sales_delivery_ids: list[uuid.UUID] | None = None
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


class SalesInvoiceLinkedDeliveryItem(BaseModel):
    id: uuid.UUID
    delivery_date: date
    document_no: str | None


class SalesInvoiceListItem(BaseModel):
    """Belge listesi / e-Fatura sekmesi için hafif satır (sipariş özeti ile)."""

    id: uuid.UUID
    sales_order_id: uuid.UUID
    order_document_no: str | None = None
    partner_id: uuid.UUID
    currency_code: str
    invoice_date: date
    document_no: str | None
    status: str
    e_invoice_uuid: str | None = None
    e_invoice_status: str | None = None
    e_invoice_sent_at: datetime | None = None
    e_invoice_type: str | None = None
    linked_delivery_document_nos: list[str] = Field(
        default_factory=list,
        description="Bağlı irsaliye belge numaraları (link sırası; legacy sales_delivery_id dahil).",
    )


class SalesInvoiceHeaderResponse(BaseModel):
    id: uuid.UUID
    sales_order_id: uuid.UUID
    sales_delivery_id: uuid.UUID | None
    sales_delivery_ids: list[uuid.UUID] = Field(default_factory=list)
    linked_deliveries: list[SalesInvoiceLinkedDeliveryItem] = Field(default_factory=list)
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


class FlowPostedDocumentRef(BaseModel):
    """Akış satırında POSTED belge — liste / popup için id, no ve temel üst bilgiler."""

    id: uuid.UUID
    document_no: str | None = None
    document_date: date | None = Field(default=None, description="İrsaliye: teslim tarihi; fatura: fatura tarihi")
    reference_no: str | None = Field(default=None, description="İrsaliye referansı (varsa)")
    transport_method: str | None = Field(default=None, description="İrsaliye taşıma şekli kodu")
    e_invoice_status: str | None = Field(default=None, description="Fatura e-belge durumu (varsa)")
    e_invoice_uuid: str | None = Field(default=None, description="Fatura e-belge UUID (varsa)")
    e_invoice_sent_at: datetime | None = Field(default=None, description="Fatura e-belge gönderim zamanı (varsa)")
    linked_delivery_document_nos: list[str] = Field(
        default_factory=list,
        description="Fatura: bağlı POSTED irsaliye belge no'ları (varsa).",
    )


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

    delivery_note_policy: str = Field(
        default="REQUIRED",
        description="REQUIRED: irsaliye ile sevk; NOT_USED: doğrudan faturada stok çıkışı.",
    )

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
    latest_posted_invoice_document_no: str | None = None
    latest_posted_invoice_delivery_document_nos: list[str] = Field(
        default_factory=list,
        description="Son POSTED faturaya bağlı irsaliye belge no'ları (varsa).",
    )
    posted_deliveries: list[FlowPostedDocumentRef] = Field(
        default_factory=list,
        description="POSTED teslimatlar (tarih yeniden eskiye, UI navigasyon).",
    )
    posted_invoices: list[FlowPostedDocumentRef] = Field(
        default_factory=list,
        description="POSTED faturalar (tarih yeniden eskiye, UI navigasyon).",
    )
