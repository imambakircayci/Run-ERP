"""Satış hub KPI kartları — dönem bazlı tutar özetleri (TRY)."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_order_header import SalesOrderHeader
from app.services.sales_invoice_service import SalesInvoiceService
from app.services.sales_order_money import header_grand_total_inc_vat


def _to_try(amount_local: Decimal, currency_code: str | None, exchange_rate: Decimal | None) -> Decimal:
    ccy = (currency_code or "TRY").strip().upper()[:3]
    if ccy == "TRY":
        return amount_local
    fx = exchange_rate if exchange_rate is not None and exchange_rate > 0 else Decimal("1")
    return (amount_local * fx).quantize(Decimal("0.01"))


def _invoice_line_inc_vat_total(line) -> Decimal:
    return SalesInvoiceService._line_total_for_voucher(
        quantity=Decimal(str(line.quantity)),
        unit_price=Decimal(str(line.unit_price)) if line.unit_price is not None else None,
        discount_percent=Decimal(str(line.line_discount_percent)) if line.line_discount_percent is not None else None,
        discount_amount=Decimal(str(line.line_discount_amount)) if line.line_discount_amount is not None else None,
        otv_rate=Decimal(str(line.otv_rate)) if line.otv_rate is not None else None,
        vat_rate=Decimal(str(line.vat_rate)) if line.vat_rate is not None else None,
    )


def _invoice_header_grand_inc_vat(inv: SalesInvoiceHeader) -> Decimal:
    return sum((_invoice_line_inc_vat_total(ln) for ln in (inv.lines or [])), start=Decimal("0"))


ACTIVE_ORDER_STATUSES_OPEN = frozenset(
    {
        "DRAFT",
        "CONFIRMED",
        "PARTIALLY_DELIVERED",
        "DELIVERED",
        "PARTIALLY_INVOICED",
    },
)


class SalesHubKpiService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def hub_kpi_summary(
        self,
        *,
        date_from: date,
        date_to: date,
    ) -> dict[str, object]:
        today = date.today()
        overdue_cutoff = today - timedelta(days=30)

        # --- Açık siparişler (NORMAL), dönem içi order_date, faturalı değil ---
        stmt_o = (
            select(SalesOrderHeader)
            .where(
                SalesOrderHeader.order_kind == "NORMAL",
                SalesOrderHeader.order_date >= date_from,
                SalesOrderHeader.order_date <= date_to,
                SalesOrderHeader.status.in_(ACTIVE_ORDER_STATUSES_OPEN),
            )
            .options(selectinload(SalesOrderHeader.lines))
        )
        r_o = await self._session.execute(stmt_o)
        orders = list(r_o.scalars().unique().all())

        open_volume_try = Decimal("0")
        by_status: dict[str, int] = {}
        for h in orders:
            st = (h.status or "").strip().upper()
            by_status[st] = by_status.get(st, 0) + 1
            local = header_grand_total_inc_vat(h)
            open_volume_try += _to_try(local, h.currency_code, h.exchange_rate)

        # --- Faturalar: POSTED STANDARD (dönem invoice_date) ---
        stmt_i = (
            select(SalesInvoiceHeader)
            .where(
                SalesInvoiceHeader.status == "POSTED",
                SalesInvoiceHeader.invoice_kind == "STANDARD",
                SalesInvoiceHeader.invoice_date >= date_from,
                SalesInvoiceHeader.invoice_date <= date_to,
            )
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        r_i = await self._session.execute(stmt_i)
        invoices_std = list(r_i.scalars().unique().all())

        posted_total_try = Decimal("0")
        overdue_amount_try = Decimal("0")
        e_invoice_count = 0
        for inv in invoices_std:
            local = _invoice_header_grand_inc_vat(inv)
            posted_total_try += _to_try(local, inv.currency_code, inv.exchange_rate)
            uid = (inv.e_invoice_uuid or "").strip()
            if uid or inv.e_invoice_sent_at is not None:
                e_invoice_count += 1
            du = inv.due_date
            if du is not None and du < overdue_cutoff:
                overdue_amount_try += _to_try(local, inv.currency_code, inv.exchange_rate)

        # --- Kredi notları (iade tutarı özeti) ---
        stmt_c = (
            select(SalesInvoiceHeader)
            .where(
                SalesInvoiceHeader.status == "POSTED",
                SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
                SalesInvoiceHeader.invoice_date >= date_from,
                SalesInvoiceHeader.invoice_date <= date_to,
            )
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        r_c = await self._session.execute(stmt_c)
        credits = list(r_c.scalars().unique().all())

        credit_note_count = len(credits)
        return_amount_try = Decimal("0")
        for inv in credits:
            local = _invoice_header_grand_inc_vat(inv)
            return_amount_try += _to_try(local, inv.currency_code, inv.exchange_rate)

        # --- İade siparişleri (RETURN): durum kırılımı ---
        stmt_r = (
            select(SalesOrderHeader)
            .where(
                SalesOrderHeader.order_kind == "RETURN",
                SalesOrderHeader.order_date >= date_from,
                SalesOrderHeader.order_date <= date_to,
            )
            .options(selectinload(SalesOrderHeader.lines))
        )
        r_r = await self._session.execute(stmt_r)
        ret_orders = list(r_r.scalars().unique().all())

        return_status_draft = 0
        return_status_active = 0
        for h in ret_orders:
            st = (h.status or "").strip().upper()
            if st == "DRAFT":
                return_status_draft += 1
            elif st != "CANCELLED":
                return_status_active += 1

        return {
            "period": {"from": date_from.isoformat(), "to": date_to.isoformat()},
            "open_orders": {
                "count": len(orders),
                "open_volume_try": str(open_volume_try.quantize(Decimal("0.01"))),
                "by_status": by_status,
            },
            "invoices": {
                "posted_in_period_count": len(invoices_std),
                "posted_total_try": str(posted_total_try.quantize(Decimal("0.01"))),
                "e_invoice_count": e_invoice_count,
                "overdue_amount_try": str(overdue_amount_try.quantize(Decimal("0.01"))),
                "overdue_days_threshold": 30,
            },
            "returns": {
                "return_order_count": len(ret_orders),
                "credit_note_count": credit_note_count,
                "return_amount_try": str(return_amount_try.quantize(Decimal("0.01"))),
                "return_orders_draft": return_status_draft,
                "return_orders_in_progress": return_status_active,
            },
        }
