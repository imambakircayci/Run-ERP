"""Satış iade faturası iş kuralları.

Normal satış faturası akışından ayrı endpoint bağımlılığı olarak kullanılır.
Taslak, güncelleme, onay, 603 mal girişi ve cari alacak fişi davranışları
temel fatura servisindeki ortak altyapıyı kullanır.
"""

from __future__ import annotations

from app.services.sales_invoice_service import SalesInvoiceService


class SalesReturnInvoiceService(SalesInvoiceService):
    """İade faturası (credit note) ve iade edilebilir satır servisi."""

