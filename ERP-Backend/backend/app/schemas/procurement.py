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
    branch_id: uuid.UUID | None = None
    warehouse_id: uuid.UUID = Field(description="Stok giriş deposu (101 hareketi hedefi).")


class PurchaseReceiptCreate(BaseModel):
    # Siparişsiz mal kabulde tedarikçi opsiyoneldir; siparişe bağlı satırlarda zorunludur.
    partner_id: uuid.UUID | None = None
    receipt_date: date
    document_no: str | None = Field(None, max_length=64)
    reference_no: str | None = Field(None, max_length=128)
    currency_code: str = Field(default="TRY", max_length=3)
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
    supplier_invoice_unit_price: Decimal | None = None
    supplier_invoice_line_amount: Decimal | None = None
    supplier_invoice_vat_rate_percent: Decimal | None = None
    supplier_invoice_additional_tax_rate_percent: Decimal | None = None
    purchase_order_line_id: uuid.UUID | None
    stock_movement_id: uuid.UUID | None
    branch_id: uuid.UUID | None = None
    warehouse_id: uuid.UUID | None = None
    # İade (RETURN / RETURN_INV) satırları: kaynak SAF satırı ve başlığı (çoklu MAK tek SAFI cap / UI kilidi).
    source_purchase_receipt_line_id: uuid.UUID | None = None
    source_purchase_receipt_header_id: uuid.UUID | None = Field(
        default=None,
        description="Kaynak SAF (MAK) başlık id; satır `source_purchase_receipt_line_id` üzerinden çözülür.",
    )

    model_config = {"from_attributes": True}


class PurchaseReceiptLinkedOrderRef(BaseModel):
    """MAK satırlarından türeyen SAS başlığı (birleşik mal kabulde birden fazla olabilir)."""

    id: uuid.UUID
    document_no: str | None = None


class PurchaseReceiptSourceRef(BaseModel):
    """İade (RETURN / RETURN_INV) satırlarının işaret ettiği kaynak SAF özeti."""

    id: uuid.UUID
    document_no: str | None = None
    purchase_invoice_document_no: str | None = None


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
    supplier_invoice_doc_kind: str | None = None
    supplier_invoice_payment_term_days: int | None = None
    supplier_invoice_due_date: date | None = None
    supplier_invoice_fx_rate: Decimal | None = None
    purchase_invoice_document_no: str | None = None
    supplier_purchase_invoice_group_id: uuid.UUID | None = None
    supplier_purchase_invoice_primary_receipt_id: uuid.UUID | None = None
    status: str
    currency_code: str
    created_by: uuid.UUID | None
    created_by_name: str | None = Field(None, description="Oluşturan kullanıcı tam adı (veya e-posta öneki).")
    posted_at: object | None
    created_at: object
    updated_at: object
    lines: list[PurchaseReceiptLineResponse] = Field(default_factory=list)
    purchase_order_id: uuid.UUID | None = Field(
        default=None, description="İlk sipariş bağlantısının başlık id (geriye dönük / tek SAS özeti)."
    )
    purchase_order_document_no: str | None = None
    linked_purchase_orders: list[PurchaseReceiptLinkedOrderRef] = Field(
        default_factory=list,
        description="MAK'ta yer alan tüm SAS başlıkları (satır sırasına göre benzersiz).",
    )
    purchase_requisition_id: uuid.UUID | None = None
    purchase_requisition_document_no: str | None = None
    # İade akışı alanları:
    kind: str = Field(
        default="STANDARD",
        description="STANDARD = mal kabul; RETURN_INV = fatura iadesi (SAFI, MIA yok); RETURN = eski ayrı MIA+SAFI.",
    )
    source_purchase_receipt_id: uuid.UUID | None = Field(
        default=None,
        description="RETURN / RETURN_INV belgelerde dolu: kaynak SAF başlığı.",
    )
    source_purchase_receipt_document_no: str | None = Field(
        default=None,
        description="Kaynak SAF belge no (görüntüleme).",
    )
    linked_source_receipts: list[PurchaseReceiptSourceRef] = Field(
        default_factory=list,
        description="RETURN / RETURN_INV: kaynak SAF satır referansından türetilen tüm kaynak başlıklar (distinct).",
    )

    model_config = {"from_attributes": True}


class PurchaseReturnLineCreate(BaseModel):
    """Satınalma iade fatura satırı; kaynaktan miktar kadarı iade edilir."""

    source_purchase_receipt_line_id: uuid.UUID = Field(
        description="İade edilecek SAF satırı (cap kontrolü bu satıra göre yapılır).",
    )
    quantity: Annotated[
        Decimal,
        Field(gt=0, description="İade miktarı; kaynak satırın kalan iade tavanını aşamaz."),
    ]


class PurchaseReturnCreate(BaseModel):
    """Satınalma iade faturası: tek atışta MAK iade (MIA) + tedarikçi iade fişi (SAFI)."""

    source_purchase_receipt_id: uuid.UUID = Field(
        description="Kaynak SAF belgesi (kind=STANDARD, supplier_purchase_invoice_no dolu).",
    )
    source_purchase_receipt_ids: list[uuid.UUID] | None = Field(
        default=None,
        description="Tek SAFI altında iade edilecek kaynak SAF belgeleri. Boşsa source_purchase_receipt_id tek kaynak kabul edilir.",
    )
    receipt_date: date = Field(description="Mal kabul iade tarihi (MIA belge tarihi).")
    invoice_date: date = Field(description="Tedarikçi iade fatura belge tarihi (SAFI).")
    supplier_purchase_invoice_no: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description="Tedarikçi tarafından düzenlenen iade fatura no.",
    )
    fx_rate: Decimal | None = Field(
        default=None,
        gt=Decimal("0"),
        description="Döviz belgeleri için belge para biriminden TRY'ye çarpan; verilmezse genel kurlardan çekilir.",
    )
    payment_term_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Ödeme koşulu (gün); voucher header'a yazılır.",
    )
    due_date: date | None = Field(
        default=None,
        description="Vade tarihi; verilmezse fatura tarihi + ödeme koşulundan hesaplanır.",
    )
    supplier_invoice_doc_kind: Literal[
        "E_INVOICE",
        "E_ARCHIVE",
        "PAPER",
        "DELIVERY_NOTE",
        "INVOICE_RETURN",
    ] | None = Field(
        default=None,
        description="İade cari fişinde belge türü; INVOICE_RETURN = düzenlenen iade faturası kaydı.",
    )
    lines: list[PurchaseReturnLineCreate] = Field(min_length=1)

    @field_validator("supplier_purchase_invoice_no", mode="before")
    @classmethod
    def _strip_inv_no(cls, v: str) -> str:
        s = (v or "").strip()
        if not s:
            raise ValueError("Tedarikçi iade fatura numarası zorunludur.")
        return s


class PurchaseReturnableLine(BaseModel):
    """İade ekranı için kaynak SAF satırı + cap (kalan iade tavanı)."""

    source_purchase_receipt_line_id: uuid.UUID
    line_no: int
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    invoiced_quantity: Decimal = Field(
        description="Faturadaki orijinal miktar (kaynak satır quantity).",
    )
    already_returned_quantity: Decimal = Field(
        description="Bu satır için daha önce iade edilen miktar (DRAFT + POSTED toplamı).",
    )
    remaining_quantity: Decimal = Field(
        description="İade edilebilecek kalan miktar = invoiced - already_returned.",
    )
    unit_price: Decimal
    vat_rate_percent: Decimal
    additional_tax_rate_percent: Decimal
    branch_id: uuid.UUID | None = None
    warehouse_id: uuid.UUID | None = None


class PurchaseReturnableSourceResponse(BaseModel):
    """Bir SAF için iade ekranını besleyen başlık + satır snapshot'ı."""

    source_purchase_receipt_id: uuid.UUID
    source_document_no: str | None = None
    source_supplier_invoice_no: str | None = None
    source_invoice_date: date | None = None
    partner_id: uuid.UUID | None = None
    currency_code: str
    lines: list[PurchaseReturnableLine] = Field(default_factory=list)


class RegisterSupplierPurchaseInvoiceLine(BaseModel):
    """Mal kabul satırı ile eşleşen veya bağlantısız ek matrah; cari fiş toplamı tüm satırların matrah+vergisinden hesaplanır."""

    receipt_line_id: uuid.UUID | None = Field(
        default=None,
        description="Mal kabul satırı; boş bırakılırsa yalnızca cari fişe yansıyan ek matrah (mal kabul satırı olmadan).",
    )
    unit_price: Annotated[
        Decimal | None,
        Field(ge=0, description="Tedarikçi fatura satırındaki net birim fiyat snapshot'ı."),
    ] = None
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
    receipt_ids: list[uuid.UUID] | None = Field(
        default=None,
        description="Tek tedarikçi faturası altında birleştirilecek MAK başlıkları. Boşsa rota parametresindeki MAK tek belge kabul edilir.",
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
    branch_id: uuid.UUID | None = None
    warehouse_id: uuid.UUID = Field(description="Teslimat deposu (SAT satırı ile uyumlu olmalıdır).")


class PurchaseOrderCreate(BaseModel):
    partner_id: uuid.UUID
    order_date: date
    delivery_date: date | None = Field(None, description="Beklenen teslim / termin tarihi.")
    document_no: str | None = Field(None, max_length=64)
    reference_no: str | None = Field(None, max_length=128)
    currency_code: str = Field(default="TRY", min_length=3, max_length=3)
    purchase_requisition_id: uuid.UUID | None = Field(
        None,
        description="Onaylı satın alma talebi (SAT) ile ilişkilendirme.",
    )
    branch_id: uuid.UUID = Field(description="Muhasebe şubesi (branches).")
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
    branch_id: uuid.UUID | None = None
    warehouse_id: uuid.UUID | None = None

    model_config = {"from_attributes": True}


class PurchaseOrderLinkedRequisitionRef(BaseModel):
    """Siparişe bağlı SAT başlıkları (birleşik siparişlerde birden fazla olabilir)."""

    id: uuid.UUID
    document_no: str | None = Field(
        None,
        description="SAT belge numarası; yoksa istemci kısa etiket üretir.",
    )

    model_config = {"from_attributes": True}


class PurchaseOrderHeaderResponse(BaseModel):
    id: uuid.UUID
    partner_id: uuid.UUID
    order_date: date
    delivery_date: date | None = None
    document_no: str | None
    reference_no: str | None
    purchase_requisition_id: uuid.UUID | None = None
    purchase_requisition_document_no: str | None = Field(
        None,
        description="Bağlı satın alma talebinin belge numarası (görüntüleme).",
    )
    linked_purchase_requisitions: list[PurchaseOrderLinkedRequisitionRef] = Field(
        default_factory=list,
        description="Bağlı SAT başlıkları; satırlar farklı taleplerden ise birden fazla kayıt döner.",
    )
    branch_id: uuid.UUID | None = None
    status: str
    currency_code: str
    created_by: uuid.UUID | None
    created_by_name: str | None = Field(None, description="Oluşturan kullanıcı tam adı (veya e-posta öneki).")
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


PurchaseRequisitionPriority = Literal["yuksek", "normal", "dusuk"]


class PurchaseRequisitionLineCreate(BaseModel):
    material_id: uuid.UUID
    unit_of_measure_id: uuid.UUID
    quantity: Annotated[Decimal, Field(gt=0)]
    unit_price: Annotated[Decimal | None, Field(default=None, ge=0)] = None
    warehouse_id: uuid.UUID = Field(description="Talep kaleminin teslimat deposu (seçili şubeye bağlı).")
    sales_order_header_id: uuid.UUID | None = Field(
        None,
        description="Kaynak müşteri satış siparişi başlığı (sipariş bazlı SAT üretimi).",
    )
    sales_order_line_id: uuid.UUID | None = Field(
        None,
        description="Kaynak müşteri satış siparişi satırı (varsa malzeme hizası).",
    )
    supplier_partner_id: uuid.UUID | None = Field(
        None,
        description="Tedarikçi cari kartı önerisi; SAT personel başlığından bağımsızdır.",
    )


class PurchaseRequisitionCreate(BaseModel):
    request_date: date
    priority: PurchaseRequisitionPriority = "normal"
    currency_code: str = Field(default="TRY", min_length=3, max_length=3)
    notes: str | None = Field(None, max_length=4000)
    branch_id: uuid.UUID = Field(description="Muhasebe şube kaydı (branches).")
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
    warehouse_id: uuid.UUID | None = None
    sales_order_header_id: uuid.UUID | None = None
    sales_order_line_id: uuid.UUID | None = None
    supplier_partner_id: uuid.UUID | None = None

    model_config = {"from_attributes": True}


class PurchaseRequisitionHeaderResponse(BaseModel):
    id: uuid.UUID
    document_no: str | None = None
    request_date: date
    priority: PurchaseRequisitionPriority = "normal"
    currency_code: str = "TRY"
    status: str
    notes: str | None
    branch_id: uuid.UUID | None = None
    partner_id: uuid.UUID | None = None
    contact_person: str | None = None
    created_by: uuid.UUID | None
    created_by_name: str | None = Field(None, description="Oluşturan kullanıcı tam adı (veya e-posta öneki).")
    created_at: object
    updated_at: object
    lines: list[PurchaseRequisitionLineResponse] = Field(default_factory=list)
    has_open_po_capacity: bool | None = Field(
        None,
        description="Onaylı taleplerde: pozitif talep satırı varsa ek sipariş açılabilir (SAT tarafında kalan kapasite zorunlu değil).",
    ),
    has_linked_purchase_order: bool = Field(
        False,
        description="Bu talebe bağlı en az bir satın alma siparişi (SAS) başlığı var mı — silme ve UI.",
    )

    model_config = {"from_attributes": True}
