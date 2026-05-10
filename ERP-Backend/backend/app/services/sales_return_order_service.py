"""Satış iade siparişi iş kuralları.

Bu servis iade siparişi giriş noktalarını normal satış siparişi servisinden
ayırır; ortak sipariş davranışları için temel servisi kullanır.
"""

from __future__ import annotations

from app.services.sales_order_service import SalesOrderService


class SalesReturnOrderService(SalesOrderService):
    """Kaynak faturadan iade siparişi ve iade kredi bağlamı servisi."""

