"""Satınalma / mal kabul sabitleri."""

from decimal import Decimal

PURCHASE_RECEIPT_LINE_REF = "PURCHASE_RECEIPT_LINE"

# Stok listelerinde 101: sipariş satırı bağlı olmayan MAK kalemi için Türkçe açıklama
MAK_ORDERLESS_RECEIPT_MOVEMENT_LABEL_TR = "Mal kabul ile siparişsiz giriş"

# SAS başlık durumu (küçük harf; API/DB ile uyumlu)
PO_STATUS_OPEN = "open"
PO_STATUS_PARTIAL = "partial"
PO_STATUS_CLOSED = "closed"
PO_STATUS_CANCELLED = "cancelled"

# Üç yönlü eşleşme (doküman §6.2) — servis/validasyonda kullanım için
THREE_WAY_QTY_TOLERANCE_PERCENT = Decimal("2")
THREE_WAY_PRICE_TOLERANCE_PERCENT = Decimal("5")

# SAT (talep) durumu — küçük harf, API/DB ile uyumlu
PR_STATUS_DRAFT = "draft"
PR_STATUS_SUBMITTED = "submitted"
PR_STATUS_APPROVED = "approved"

# Mal kabul belgesi türü (purchase_receipt_headers.kind):
#   STANDARD  = mal kabul (MAK / SAF)
#   RETURN    = eski / ayrı iade mal kabul belgesi (MIA / SAFI) — kaynak SAF üzerinden (artık üretilmez)
#   RETURN_INV = fatura iadesi: SAFI + 122 + cari; ayrı MIA ``document_no`` atanmaz (mal kabul listesinde görünmez)
RECEIPT_KIND_STANDARD = "STANDARD"
RECEIPT_KIND_RETURN = "RETURN"
RECEIPT_KIND_RETURN_INVOICE_ONLY = "RETURN_INV"

# Kaynak SAF'a bağlı iade başlıkları (cap / silme kilidi / liste kind=RETURN API filtresi)
PURCHASE_HEADER_RETURN_KINDS: tuple[str, ...] = (
    RECEIPT_KIND_RETURN,
    RECEIPT_KIND_RETURN_INVOICE_ONLY,
)

# Belge no prefiksleri (procurement_doc_number ile birlikte): MIA = Mal İade,
# SAFI = Satınalma Faturası İade (sistem fatura numarası).
RECEIPT_DOC_PREFIX_STANDARD = "MAK"
RECEIPT_DOC_PREFIX_RETURN = "MIA"
INVOICE_DOC_PREFIX_STANDARD = "SAF"
INVOICE_DOC_PREFIX_RETURN = "SAFI"
