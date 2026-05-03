import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator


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
    partner_id: uuid.UUID
    receipt_date: date
    document_no: str | None = Field(None, max_length=64)
    reference_no: str | None = Field(None, max_length=128)
    currency_code: str = Field(default="TRY", max_length=3)
    warehouse_id: uuid.UUID = Field(description="Giriş deposu (stok 101 hedefi).")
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
    supplier_purchase_invoice_no: str | None = None
    # Tedarikçi alış faturası kaydı sırasında kullanıcının girdiği belge tarihi.
    # SAF (fatura) listesinde "Belge tarihi" sütunu için; geriye dönük uyumlulukta
    # `receipt_date`'e fallback yapılır.
    supplier_invoice_date: date | None = None
    purchase_invoice_document_no: str | None = None
    status: str
    currency_code: str
    warehouse_id: uuid.UUID | None
    created_by: uuid.UUID | None
    posted_at: object | None
    created_at: object
    updated_at: object
    lines: list[PurchaseReceiptLineResponse] = Field(default_factory=list)
    purchase_order_id: uuid.UUID | None = Field(
        default=None, description="İlk satırdaki sipariş bağlantısının başlık id (görüntüleme)."
    )
    purchase_order_document_no: str | None = None
    purchase_requisition_id: uuid.UUID | None = None
    purchase_requisition_document_no: str | None = None

    model_config = {"from_attributes": True}


class RegisterSupplierPurchaseInvoiceLine(BaseModel):
    """Mal kabul satırı ile eşleşen veya bağlantısız ek matrah; cari fiş toplamı tüm satırların matrah+vergisinden hesaplanır."""

    receipt_line_id: uuid.UUID | None = Field(
        default=None,
        description="Mal kabul satırı; boş bırakılırsa yalnızca cari fişe yansıyan ek matrah (mal kabul satırı olmadan).",
    )
    line_amount: Annotated[Decimal, Field(gt=0, description="Matrah (KDV hariç), mal kabul satırından farklı girilebilir.")]
    vat_rate_percent: Annotated[Decimal, Field(default=Decimal("0"), ge=0, le=100)]
    additional_tax_rate_percent: Annotated[Decimal, Field(default=Decimal("0"), ge=0, le=100)]


class RegisterSupplierPurchaseInvoice(BaseModel):
    """Kesinleşmiş mal kabul üzerinden tedarikçi fatura no + cari (PARTNER_CREDIT) fişi."""

    supplier_purchase_invoice_no: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description="Tedarikçi faturasındaki resmi seri/sıra veya fatura no.",
    )
    invoice_date: date = Field(
        ...,
        description="Cari fişi belge tarihi ve mali yıl (KOBİ fiş girişi).",
    )
    fx_rate: Decimal | None = Field(
        default=None,
        gt=Decimal("0"),
        description="Döviz belgeleri için: belge para biriminden YTL'ye çarpan (1 USD = X TRY gibi). "
        "Verilmezse, genel kurlar tablosundan fatura tarihine göre aranır.",
    )
    lines: list[RegisterSupplierPurchaseInvoiceLine] | None = Field(
        default=None,
        description="Verilirse her mal kabul satırı receipt_line_id ile tam olarak bir kez; ek satırlar receipt_line_id olmadan olabilir. "
        "Cari fiş brütü tüm satırların matrah ve vergi oranlarından hesaplanır. Verilmezse mal kabuldeki kayıtlı satır tutarları kullanılır.",
    )
    # Cari fiş başlığına yansıyan opsiyonel ek alanlar (PI / SUPPLIER_PURCHASE_INVOICE):
    supplier_invoice_doc_kind: Literal["E_INVOICE", "E_ARCHIVE", "PAPER", "DELIVERY_NOTE"] | None = Field(
        default=None,
        description="Tedarikçi fatura türü (e-Fatura, e-Arşiv, kağıt, irsaliyeli). Voucher header'a yazılır.",
    )
    payment_term_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Ödeme koşulu (gün); voucher header'a yazılır. 0 veya null ise vade = belge tarihi.",
    )
    due_date: date | None = Field(
        default=None,
        description="Vade tarihi (genelde belge tarihi + ödeme koşulu). Belirtilmezse voucher header'da boş kalır.",
    )

    @field_validator("supplier_purchase_invoice_no", mode="before")
    @classmethod
    def _strip_inv_no(cls, v: str) -> str:
        s = (v or "").strip()
        if not s:
            raise ValueError("Fatura numarası zorunludur.")
        return s


class PurchaseOrderLineCreate(BaseModel):
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    ordered_quantity: Annotated[Decimal, Field(gt=0)]
    unit_price: Annotated[Decimal, Field(ge=0)]
    purchase_requisition_line_id: uuid.UUID | None = None


class PurchaseOrderCreate(BaseModel):
    partner_id: uuid.UUID
    order_date: date
    document_no: str | None = Field(None, max_length=64)
    reference_no: str | None = Field(None, max_length=128)
    currency_code: str = Field(default="TRY", min_length=3, max_length=3)
    purchase_requisition_id: uuid.UUID | None = Field(
        None,
        description="Onaylı satın alma talebi (SAT) ile ilişkilendirme.",
    )
    branch_id: uuid.UUID = Field(description="Muhasebe şubesi (branches).")
    warehouse_id: uuid.UUID = Field(description="Teslimat / stok şubesi deposu (warehouses).")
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
    purchase_requisition_line_id: uuid.UUID | None = None

    model_config = {"from_attributes": True}


class PurchaseOrderHeaderResponse(BaseModel):
    id: uuid.UUID
    partner_id: uuid.UUID
    order_date: date
    document_no: str | None
    reference_no: str | None
    purchase_requisition_id: uuid.UUID | None = None
    purchase_requisition_document_no: str | None = Field(
        None,
        description="Bağlı satın alma talebinin belge numarası (görüntüleme).",
    )
    branch_id: uuid.UUID | None = None
    warehouse_id: uuid.UUID | None = None
    status: str
    currency_code: str
    created_by: uuid.UUID | None
    created_at: object
    updated_at: object
    lines: list[PurchaseOrderLineResponse] = Field(default_factory=list)
    has_purchase_receipt: bool = Field(
        default=False,
        description="Herhangi bir mal kabul satırı bu sipariş satırına bağlıysa doğru.",
    )
    has_posted_purchase_receipt: bool = Field(
        default=False,
        description="Post edilmiş mal kabul bu siparişe bağlıysa doğru; silme engellenir.",
    )
    has_supplier_purchase_invoice: bool = Field(
        default=False,
        description="Bu sipariş satırları üzerinden kesilmiş tedarikçi alış faturası varsa doğru; silme engellenir.",
    )

    model_config = {"from_attributes": True}


class PurchaseRequisitionLineCreate(BaseModel):
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Annotated[Decimal, Field(gt=0)]
    unit_price: Annotated[Decimal, Field(ge=0)]


class PurchaseRequisitionCreate(BaseModel):
    request_date: date
    notes: str | None = Field(None, max_length=4000)
    branch_id: uuid.UUID = Field(description="Muhasebe şube kaydı (branches).")
    warehouse_id: uuid.UUID
    partner_id: uuid.UUID | None = Field(
        None,
        description="Cari servisinde personel rolü olan iş ortağı (partners.is_personnel).",
    )
    contact_person: str | None = Field(None, max_length=255)
    lines: list[PurchaseRequisitionLineCreate] = Field(min_length=1)


class PurchaseRequisitionLineResponse(BaseModel):
    id: uuid.UUID
    header_id: uuid.UUID
    line_no: int
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Decimal
    unit_price: Decimal | None

    model_config = {"from_attributes": True}


class PurchaseRequisitionHeaderResponse(BaseModel):
    id: uuid.UUID
    document_no: str | None = None
    request_date: date
    status: str
    notes: str | None
    branch_id: uuid.UUID | None = None
    warehouse_id: uuid.UUID | None = None
    partner_id: uuid.UUID | None = None
    contact_person: str | None = None
    created_by: uuid.UUID | None
    created_by_name: str | None = Field(None, description="Oluşturan kullanıcı tam adı (veya e-posta öneki).")
    created_at: object
    updated_at: object
    lines: list[PurchaseRequisitionLineResponse] = Field(default_factory=list)
    has_open_po_capacity: bool | None = Field(
        None,
        description="Onaylı taleplerde: en az bir satırda siparişlenecek kalan miktar var mı (detay/liste dışı genelde null).",
    )

    model_config = {"from_attributes": True}
