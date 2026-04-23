"""Sipariş başlığı için KDV+ÖTV dahil genel tutar (onay / kredi kontrolü)."""

from __future__ import annotations

from decimal import Decimal

from app.models.sales.sales_order_header import SalesOrderHeader
def _apply_line_discounts_ex(line_net_ex: Decimal, pct: Decimal | None, amt: Decimal | None) -> Decimal:
    n = line_net_ex
    if pct is not None and pct > 0:
        n -= n * (pct / Decimal("100"))
    if amt is not None and amt > 0:
        n -= amt
    return max(Decimal("0"), n)


def _line_otv_amount(net_after_disc: Decimal, otv_pct: Decimal) -> Decimal:
    if otv_pct <= 0:
        return Decimal("0")
    return net_after_disc * (otv_pct / Decimal("100"))


def _line_vat_amount(net_after_disc_plus_otv: Decimal, vat_pct: Decimal) -> Decimal:
    if vat_pct <= 0:
        return Decimal("0")
    return net_after_disc_plus_otv * (vat_pct / Decimal("100"))


def header_grand_total_inc_vat(header: SalesOrderHeader) -> Decimal:
    """Satır iskontosu + başlık iskontosu sonrası genel toplam (sipariş para biriminde).

    Dinamik paketlerde bileşen satırları (PACKAGE_COMPONENT) kök satırın fiyatına yansır;
    kök + bileşenleri toplamak çift sayım yapar — yalnızca NORMAL ve PACKAGE_ROOT dahil edilir.
    """
    lines = [ln for ln in header.lines if ln.line_kind in ("NORMAL", "PACKAGE_ROOT")]
    if not lines:
        return Decimal("0")

    line_nets: list[tuple[Decimal, Decimal, Decimal]] = []
    subtotal_ex = Decimal("0")
    for ln in lines:
        qty = Decimal(str(ln.quantity))
        unit_ex = Decimal(str(ln.unit_price)) if ln.unit_price is not None else Decimal("0")
        gross = qty * unit_ex
        subtotal_ex += gross
        pct = Decimal(str(ln.line_discount_percent)) if ln.line_discount_percent is not None else None
        amt = Decimal(str(ln.line_discount_amount)) if ln.line_discount_amount is not None else None
        net_ex = _apply_line_discounts_ex(gross, pct, amt)
        vat = Decimal(str(ln.vat_rate))
        otv = Decimal(str(ln.otv_rate)) if ln.otv_rate is not None else Decimal("0")
        line_nets.append((net_ex, vat, otv))

    after_line_discount_ex = sum(x[0] for x in line_nets)
    header_discount_ex = Decimal("0")
    adjusted = list(line_nets)

    htype = (header.header_discount_type or "none").lower()
    hdv = header.header_discount_value
    if htype == "percent" and hdv is not None:
        p = Decimal(str(hdv))
        if p > 0:
            factor = Decimal("1") - p / Decimal("100")
            header_discount_ex = after_line_discount_ex * (p / Decimal("100"))
            adjusted = [(net * factor, vat, otv) for net, vat, otv in line_nets]
    elif htype == "amount" and hdv is not None:
        amt = Decimal(str(hdv))
        if amt > 0 and after_line_discount_ex > 0:
            applied = min(amt, after_line_discount_ex)
            header_discount_ex = applied
            adjusted = []
            for net, vat, otv in line_nets:
                ratio = net / after_line_discount_ex if after_line_discount_ex > 0 else Decimal("0")
                adjusted.append((max(Decimal("0"), net - applied * ratio), vat, otv))

    net_ex_after_header = sum(x[0] for x in adjusted)
    otv_total = sum(_line_otv_amount(x[0], x[2]) for x in adjusted)
    vat_total = sum(
        _line_vat_amount(x[0] + _line_otv_amount(x[0], x[2]), x[1]) for x in adjusted
    )
    return net_ex_after_header + otv_total + vat_total
