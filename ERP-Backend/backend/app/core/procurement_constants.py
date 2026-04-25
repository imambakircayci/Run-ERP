"""Satınalma / mal kabul sabitleri."""

from decimal import Decimal

PURCHASE_RECEIPT_LINE_REF = "PURCHASE_RECEIPT_LINE"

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
