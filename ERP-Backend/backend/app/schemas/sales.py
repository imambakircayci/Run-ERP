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
    line_key: str | None = Field(default=None, description="Frontend satır anahtarı; paket parent eşlemesi için.")
    parent_key: str | None = Field(default=None, description="Frontend paket üst satır anahtarı.")
    line_kind: Literal["NORMAL", "PACKAGE_ROOT", "PACKAGE_COMPONENT"] | None = None
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Decimal = Field(gt=0)
    unit_price: Decimal | None = None
    line_discount_percent: Decimal | None = None
    line_discount_amount: Decimal | None = None
    vat_rate: Decimal | None = None
    otv_rate: Decimal | None = None
    source_invoice_line_id: uuid.UUID | None = Field(
        default=None,
        description="İade siparişi (RETURN) — kaynak fatura satırı.",
    )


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
    ship_to_address_snapshot: str | None = None
    order_title: str | None = None
    special_case_code: str | None = None
    special_case_note: str | None = None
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
    source_invoice_line_id: uuid.UUID | None = None
    # RETURN sipariş satırı — kaynak fatura satırına göre türetilir (yalnızca order_kind=RETURN).
    return_source_invoice_quantity: Decimal | None = None
    return_already_returned_quantity: Decimal | None = None
    return_max_returnable_quantity: Decimal | None = None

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
    order_kind: str = "NORMAL"
    source_invoice_id: uuid.UUID | None = None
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
    ship_to_address_snapshot: str | None = None
    order_title: str | None = None
    special_case_code: str | None = None
    special_case_note: str | None = None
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
    estimated_arrival_at: datetime | None = None
    lines: list[SalesDeliveryLineInput]


class SalesDeliveryPatch(BaseModel):
    """Faturalanmamış teslimat güncellemesi — başlık ve isteğe bağlı satır yenilemesi."""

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
    estimated_arrival_at: datetime | None = None
    lines: list[SalesDeliveryLineInput] | None = None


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
    estimated_arrival_at: datetime | None = None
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
    driver_name: str | None = None
    driver_phone: str | None = None
    vehicle_plate: str | None = None
    vehicle_type: str | None = None
    package_count: Decimal | None = None
    gross_weight_kg: Decimal | None = None
    volume_m3: Decimal | None = None
    ship_to_address_snapshot: str | None = None
    estimated_arrival_at: datetime | None = None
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
    open_credit_invoice_total_qty: Decimal = Field(
        default=Decimal("0"),
        ge=0,
        description="RETURN sipariş irsaliyesi: iade faturası ile henüz kapatılmamış teslim miktarı (taslak+posted credit).",
    )
    sales_order_kind: str = Field(
        default="NORMAL",
        description="Bağlı satış siparişi türü: NORMAL veya RETURN.",
    )


class SalesDeliveryDetailResponse(SalesDeliveryHeaderResponse):
    partner_id: uuid.UUID
    order_document_no: str | None
    order_reference_no: str | None
    delivered_total_qty: Decimal = Field(ge=0)
    linked_invoice_count: int = Field(ge=0)
    uninvoiced_open_total_qty: Decimal = Field(ge=0)
    open_credit_invoice_total_qty: Decimal = Field(default=Decimal("0"), ge=0)
    sales_order_kind: str = Field(default="NORMAL", description="Bağlı satış siparişi türü: NORMAL veya RETURN.")


class SalesInvoiceLineInput(BaseModel):
    sales_order_line_id: uuid.UUID
    quantity: Decimal = Field(gt=0)
    # Opsiyonel birim fiyat override'ı; verilmezse sipariş satırının fiyatı kullanılır.
    unit_price: Decimal | None = Field(default=None, ge=0)


class SalesInvoiceStandaloneLineInput(BaseModel):
    line_no: int = Field(ge=1)
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Decimal = Field(gt=0)
    unit_price: Decimal = Field(ge=0)
    line_discount_percent: Decimal | None = None
    line_discount_amount: Decimal | None = None
    vat_rate: Decimal = Field(default=Decimal("0"))
    otv_rate: Decimal = Field(default=Decimal("0"))
    material_number_snapshot: str | None = None
    material_name_snapshot: str | None = None
    material_type_snapshot: str | None = None
    description_snapshot: str | None = None


class SalesInvoiceStandaloneUpsert(BaseModel):
    partner_id: uuid.UUID
    invoice_date: date
    document_no: str | None = None
    note: str | None = None
    ship_to_address_snapshot: str | None = None
    billing_address_snapshot: str | None = None
    warehouse_id: uuid.UUID | None = None
    currency_code: str = Field(default="TRY", max_length=3)
    exchange_rate: Decimal | None = None
    exchange_rate_date: date | None = None
    due_date: date | None = None
    lines: list[SalesInvoiceStandaloneLineInput]

    @field_validator("currency_code", mode="before")
    @classmethod
    def _norm_ccy(cls, v: object) -> str:
        if v is None:
            return "TRY"
        s = str(v).strip().upper()[:3]
        return s if len(s) == 3 else "TRY"


class SalesInvoiceCreate(BaseModel):
    sales_order_id: uuid.UUID
    # Çoklu sipariş faturalama: birincil sipariş `sales_order_id`, tamamı bu listede.
    sales_order_ids: list[uuid.UUID] | None = None
    sales_delivery_id: uuid.UUID | None = None
    sales_delivery_ids: list[uuid.UUID] | None = None
    invoice_date: date
    # Çoklu siparişte vade farklıysa kullanıcının seçtiği tek vade; boşsa ilk sipariş vadesi.
    due_date: date | None = None
    document_no: str | None = None
    note: str | None = None
    ship_to_address_snapshot: str | None = None
    billing_address_snapshot: str | None = None
    warehouse_id: uuid.UUID | None = None
    lines: list[SalesInvoiceLineInput]


class SalesCreditNoteLineInput(BaseModel):
    source_invoice_line_id: uuid.UUID
    quantity: Decimal = Field(gt=0)


class SalesCreditNoteDraftCreate(BaseModel):
    source_invoice_id: uuid.UUID
    invoice_date: date
    document_no: str | None = None
    note: str | None = None
    return_reason: str | None = None
    """İade siparişi (RETURN) yolu: taslak bu siparişe bağlanır; teslimatta 603 sonrası faturada stok tekrarlanmaz."""
    return_order_id: uuid.UUID | None = None
    lines: list[SalesCreditNoteLineInput]


class SalesCreditNoteDraftUpsert(BaseModel):
    invoice_date: date | None = None
    document_no: str | None = None
    note: str | None = None
    return_reason: str | None = None
    lines: list[SalesCreditNoteLineInput]


class SalesReturnOrderDraftCreate(BaseModel):
    """POSTED satış faturasından iade siparişi taslağı."""

    source_invoice_id: uuid.UUID


class ReturnCreditContextLine(BaseModel):
    """İade siparişi satırı + kaynak fatura satırı için iade faturası üst sınırı özeti."""

    sales_order_line_id: uuid.UUID
    source_invoice_line_id: uuid.UUID
    material_id: uuid.UUID
    material_number_snapshot: str | None = None
    material_name_snapshot: str | None = None
    unit_of_measure_id: uuid.UUID
    invoice_line_quantity: Decimal
    return_order_line_qty: Decimal
    credited_qty_for_return_order: Decimal
    max_returnable_source_line: Decimal
    open_credit_qty: Decimal
    source_credit_cap_unavailable: bool = False
    delivered_quantity: Decimal = Decimal("0")
    logistics_open_qty: Decimal = Decimal("0")


class ReturnCreditContextInvoice(BaseModel):
    id: uuid.UUID
    document_no: str | None = None
    invoice_date: date
    status: str
    invoice_kind: str
    has_open_credit: bool
    lines: list[ReturnCreditContextLine]


class SalesOrderReturnCreditContext(BaseModel):
    return_order_id: uuid.UUID
    return_order_document_no: str | None = None
    source_invoice_id: uuid.UUID | None = None
    partner_id: uuid.UUID
    source_invoices: list[ReturnCreditContextInvoice]


class SalesInvoiceReturnableLine(BaseModel):
    """POSTED kaynak faturadan iade edilebilir satır özeti."""

    source_invoice_line_id: uuid.UUID
    sales_order_line_id: uuid.UUID | None = None
    parent_sales_order_line_id: uuid.UUID | None = None
    line_kind: str = "NORMAL"
    parent_material_id: uuid.UUID | None = None
    parent_material_number_snapshot: str | None = None
    parent_material_name_snapshot: str | None = None
    parent_unit_of_measure_id: uuid.UUID | None = None
    parent_order_quantity: Decimal | None = None
    component_order_quantity: Decimal | None = None
    material_id: uuid.UUID | None = None
    material_number_snapshot: str | None = None
    material_name_snapshot: str | None = None
    unit_of_measure_id: uuid.UUID | None = None
    invoice_quantity: Decimal
    already_returned: Decimal
    max_returnable: Decimal
    unit_price: Decimal | None = None
    line_discount_percent: Decimal | None = None
    line_discount_amount: Decimal | None = None
    vat_rate: Decimal
    otv_rate: Decimal


class SalesInvoiceLineResponse(BaseModel):
    id: uuid.UUID
    header_id: uuid.UUID
    line_no: int
    sales_order_line_id: uuid.UUID | None = None
    material_id: uuid.UUID | None = None
    material_number_snapshot: str | None = None
    material_name_snapshot: str | None = None
    material_type_snapshot: str | None = None
    unit_of_measure_id: uuid.UUID | None = None
    quantity: Decimal
    unit_price: Decimal | None = None
    line_discount_percent: Decimal | None = None
    line_discount_amount: Decimal | None = None
    vat_rate: Decimal
    otv_rate: Decimal
    description_snapshot: str | None = None
    source_invoice_line_id: uuid.UUID | None = None
    # Malzeme tedarik tipi (`material_master.procurement_type`, küçük harf snapshot).
    material_procurement_type: str | None = None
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
    sales_order_id: uuid.UUID | None = None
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
    invoice_kind: str = "STANDARD"
    source_invoice_id: uuid.UUID | None = None
    source_invoice_document_no: str | None = Field(
        default=None,
        description="İade faturasında (CREDIT_NOTE) kaynak satış faturasının belge no'su.",
    )
    return_reason: str | None = Field(
        default=None,
        description="İade faturasında iade nedeni (varsa).",
    )
    return_coverage: str = Field(
        default="NONE",
        description="POSTED STANDARD için: NONE | PARTIAL | FULL (kayıtlı iade kapsamı).",
    )
    returnable_amount_local: Decimal = Field(
        default=Decimal("0"),
        ge=0,
        description="POSTED STANDARD: kaynak satırlara göre kalan iade edilebilir tutar (belge para birimi, KDV dahil yaklaşık).",
    )
    due_date: date | None = None
    warehouse_id: uuid.UUID | None = None
    grand_total_inc_vat: Decimal = Field(
        default=Decimal("0"),
        ge=0,
        description="Fatura satırlarından KDV+ÖTV dahil genel tutar (belge para birimi).",
    )
    sales_delivery_ids: list[uuid.UUID] = Field(
        default_factory=list,
        description="Bağlı irsaliye kimlikleri (link sırası; legacy sales_delivery_id dahil).",
    )


class SalesInvoiceHeaderResponse(BaseModel):
    id: uuid.UUID
    sales_order_id: uuid.UUID | None = None
    partner_id: uuid.UUID
    currency_code: str = "TRY"
    exchange_rate: Decimal | None = None
    exchange_rate_date: date | None = None
    due_date: date | None = None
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
    invoice_kind: str = "STANDARD"
    source_invoice_id: uuid.UUID | None = None
    return_reason: str | None = None
    return_coverage: str = Field(default="NONE", description="STANDARD POSTED kaynak: NONE | PARTIAL | FULL")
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
    invoice_kind: str | None = Field(default=None, description="POSTED fatura için STANDARD / CREDIT_NOTE")
    linked_delivery_document_nos: list[str] = Field(
        default_factory=list,
        description="Fatura: bağlı POSTED irsaliye belge no'ları (varsa).",
    )


class FlowReturnOrderRef(BaseModel):
    """Kaynak satış faturasına bağlı iade (RETURN) siparişi — ana listeye gelmez; kaynak sipariş akışında gösterilir."""

    id: uuid.UUID
    document_no: str | None = None
    order_date: date
    status: str


class SalesOrderFlowSummaryItem(BaseModel):
    """Sipariş satırı için teklif→sipariş→teslimat→fatura→e-fatura akış özeti (liste ekranı)."""

    id: uuid.UUID
    partner_id: uuid.UUID
    order_date: date
    due_date: date | None = None
    document_no: str | None = None
    reference_no: str | None = None
    notes: str | None = Field(default=None, description="Sipariş genel notu/açıklaması (liste ekranı).")
    status: str
    currency_code: str
    grand_total_inc_vat: Decimal = Field(
        default=Decimal("0"),
        description="KDV ve ÖTV dahil genel tutar (sipariş para birimi; liste özet).",
    )
    quote_reference: str | None = None
    quote_date: date | None = None
    created_at: datetime
    updated_at: datetime

    production_step: Literal["pending", "partial", "done", "not_applicable"] = Field(
        default="not_applicable",
        description="Üretim emirleri özet adımı (satış listesi).",
    )
    production_order_total: int = Field(default=0, ge=0)
    production_open_count: int = Field(default=0, ge=0)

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
    posted_credit_notes: list[FlowPostedDocumentRef] = Field(
        default_factory=list,
        description=(
            "Bu siparişe bağlı POSTED standart faturalara karşılık kayıtlı iade faturaları "
            "(kaynak fatura source_invoice_id ile; sipariş sales_order_id üzerinde olmayabilir)."
        ),
    )
    linked_return_orders: list[FlowReturnOrderRef] = Field(
        default_factory=list,
        description="Aynı kaynak faturalara bağlı RETURN siparişleri (ana belge listesinde ayrı satır olarak yok).",
    )
    order_kind: str = Field(default="NORMAL", description="NORMAL veya RETURN (iade siparişi liste satırı).")
    source_invoice_id: uuid.UUID | None = Field(
        default=None,
        description="Kaynak satış faturası (yalnızca RETURN siparişi).",
    )
    source_invoice_document_no: str | None = Field(
        default=None,
        description="RETURN siparişinde kaynak satış faturasının belge no'su.",
    )
    order_line_count: int = Field(default=0, ge=0, description="Stok/miktar takibi yapılan satır sayısı (NORMAL+PACKAGE_ROOT).")
    order_total_qty: Decimal = Field(default=Decimal("0"), ge=0, description="Sipariş toplam miktarı (paket eşdeğeri).")
    delivered_total_qty: Decimal = Field(default=Decimal("0"), ge=0, description="Teslim edilen toplam miktar (paket eşdeğeri).")
    invoiced_total_qty: Decimal = Field(default=Decimal("0"), ge=0, description="Faturalanan toplam miktar (paket eşdeğeri).")
    open_total_qty: Decimal = Field(default=Decimal("0"), ge=0, description="Açık miktar (sipariş − faturalanan, min 0).")


class DocumentFlowReportQtyRef(BaseModel):
    """Belge akış raporu — sipariş satırına düşen belge miktar özeti."""

    document_id: uuid.UUID
    document_no: str | None = Field(default=None, description="Bağlı teslim/fatura/iade belge no.")
    document_date: date | None = Field(default=None, description="İrsaliye: teslim; fatura: fatura tarihi.")
    quantity: Decimal = Field(ge=Decimal("0"), description="Bu satıra atanmış miktar.")
    status: str = Field(default="POSTED", description="İşlem görmüş veya DRAFT/POSTING (include_drafts açıksa).")
    invoice_kind: str | None = Field(
        default=None,
        description="Fatura için STANDARD / CREDIT_NOTE; teslimatte boş.",
    )


class DocumentFlowReportLine(BaseModel):
    """Sipariş kalemi için teslim/fatura/iade dağılımı."""

    sales_order_line_id: uuid.UUID
    line_no: int
    line_kind: str = Field(default="NORMAL")
    parent_line_id: uuid.UUID | None = None
    material_id: uuid.UUID | None = None
    material_number_snapshot: str | None = None
    material_name_snapshot: str | None = None
    unit_of_measure_id: uuid.UUID | None = None

    quantity: Decimal = Field(ge=Decimal("0"))
    delivered_quantity: Decimal = Field(ge=Decimal("0"))
    invoiced_quantity: Decimal = Field(ge=Decimal("0"), description="Sipariş satırından (standart fatura özeti)")
    credited_quantity: Decimal = Field(
        ge=Decimal("0"),
        default=Decimal("0"),
        description="Kaynaklı standart faturalardan iade faturası satırları ile eşleşen toplam",
    )

    open_delivery_quantity: Decimal
    open_invoice_quantity: Decimal
    net_invoiced_quantity: Decimal = Field(ge=Decimal("0"))
    delivery_documents: list[DocumentFlowReportQtyRef] = Field(default_factory=list)
    invoice_documents: list[DocumentFlowReportQtyRef] = Field(default_factory=list)
    return_documents: list[DocumentFlowReportQtyRef] = Field(default_factory=list)
    line_has_overage: bool = False


class DocumentFlowReportHeaderTotals(BaseModel):
    order_quantity: Decimal = Field(ge=Decimal("0"))
    delivered_quantity: Decimal = Field(ge=Decimal("0"))
    invoiced_quantity: Decimal = Field(ge=Decimal("0"))
    credited_quantity: Decimal = Field(ge=Decimal("0"))
    open_delivery_quantity: Decimal = Field(ge=Decimal("0"))
    open_invoice_quantity: Decimal = Field(ge=Decimal("0"))
    net_invoiced_quantity: Decimal = Field(ge=Decimal("0"))


class DocumentFlowReportHeaderDocCounts(BaseModel):
    deliveries: int = Field(ge=0)
    standard_invoices: int = Field(ge=0)
    credit_notes: int = Field(ge=0)


FlowReportStatusLiteral = Literal["completed", "partial", "open", "has_return", "overage"]


class DocumentFlowReportOrderHeader(BaseModel):
    """Tek sipariş başlığı + kalem bazlı belge kırılımı."""

    id: uuid.UUID
    partner_id: uuid.UUID
    order_date: date
    due_date: date | None = None
    document_no: str | None = None
    reference_no: str | None = None
    status: str
    currency_code: str
    order_kind: str = Field(default="NORMAL")
    delivery_note_policy: str = Field(default="REQUIRED")
    quote_reference: str | None = None
    quote_date: date | None = None
    source_invoice_id: uuid.UUID | None = None

    flow_status: FlowReportStatusLiteral = Field(description="Liste durum rozeti (özet).")
    doc_counts: DocumentFlowReportHeaderDocCounts
    totals: DocumentFlowReportHeaderTotals
    header_has_overage: bool = False
    lines: list[DocumentFlowReportLine]


class DocumentFlowReportPageSummary(BaseModel):
    """Listelenen başlıklar için sayfa özet KPI."""

    order_rows: int = Field(ge=0, description="Dönen sipariş sayısı (sayfa).")
    total_order_quantity: Decimal = Field(ge=Decimal("0"))
    total_delivered_quantity: Decimal = Field(ge=Decimal("0"))
    total_invoiced_quantity: Decimal = Field(ge=Decimal("0"))
    total_credited_quantity: Decimal = Field(ge=Decimal("0"))
    total_open_delivery_quantity: Decimal = Field(ge=Decimal("0"))
    total_open_invoice_quantity: Decimal = Field(ge=Decimal("0"))
    completed_orders: int = Field(ge=0)
    partial_orders: int = Field(ge=0)
    open_orders: int = Field(ge=0)
    return_tagged_orders: int = Field(ge=0)


class SalesDocumentFlowReportResponse(BaseModel):
    items: list[DocumentFlowReportOrderHeader]
    summary: DocumentFlowReportPageSummary
