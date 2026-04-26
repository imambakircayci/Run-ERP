"""Satış siparişi durum kodu — teslim / fatura miktarlarına göre (stok yönetilen satırlar)."""

from __future__ import annotations

from decimal import Decimal

from app.models.sales.sales_order_line import SalesOrderLine


def _d(val: object) -> Decimal:
    try:
        return Decimal(str(val or 0))
    except Exception:
        return Decimal("0")


def order_status_from_stock_managed_lines(stock_lines: list[SalesOrderLine]) -> str:
    """
    sales_invoice_service.delete_and_rollback ve teslimat sonrası ile aynı öncelik:
    önce faturalama, sonra teslimat, son CONFIRMED.
    """
    if not stock_lines:
        return "CONFIRMED"
    has_invoiced = any(_d(ln.invoiced_quantity) > 0 for ln in stock_lines)
    if has_invoiced:
        if all(_d(ln.invoiced_quantity) >= _d(ln.quantity) for ln in stock_lines):
            return "INVOICED"
        return "PARTIALLY_INVOICED"
    has_delivery = any(_d(ln.delivered_quantity) > 0 for ln in stock_lines)
    if has_delivery:
        if all(_d(ln.delivered_quantity) >= _d(ln.quantity) for ln in stock_lines):
            return "DELIVERED"
        return "PARTIALLY_DELIVERED"
    return "CONFIRMED"
