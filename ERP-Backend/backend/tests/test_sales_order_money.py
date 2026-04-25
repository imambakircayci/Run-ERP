"""header_grand_total_inc_vat — DB gerektirmez."""

from decimal import Decimal
from types import SimpleNamespace

from app.services.sales_order_money import header_grand_total_inc_vat


def _line(**kwargs: object) -> SimpleNamespace:
    base = {
        "line_kind": "NORMAL",
        "quantity": Decimal("1"),
        "unit_price": Decimal("0"),
        "line_discount_percent": None,
        "line_discount_amount": None,
        "vat_rate": Decimal("0"),
        "otv_rate": Decimal("0"),
    }
    base.update(kwargs)
    return SimpleNamespace(**base)


def test_grand_total_counts_package_root_not_components() -> None:
    """Dinamik pakette kök satır fiyatı bileşenleri kapsar; bileşenleri toplamak çift sayım olur."""
    root = _line(
        line_kind="PACKAGE_ROOT",
        unit_price=Decimal("100"),
        vat_rate=Decimal("20"),
    )
    comp = _line(
        line_kind="PACKAGE_COMPONENT",
        unit_price=Decimal("50"),
        vat_rate=Decimal("20"),
    )
    header = SimpleNamespace(
        lines=[root, comp],
        header_discount_type="none",
        header_discount_value=None,
    )
    # Yalnız kök: 100 + %20 KDV = 120 (bileşen 50 dahil edilmez)
    assert header_grand_total_inc_vat(header) == Decimal("120")


def test_grand_total_with_otv_on_root_only() -> None:
    root = _line(
        line_kind="PACKAGE_ROOT",
        unit_price=Decimal("100"),
        vat_rate=Decimal("20"),
        otv_rate=Decimal("10"),
    )
    comp = _line(
        line_kind="PACKAGE_COMPONENT",
        unit_price=Decimal("100"),
        vat_rate=Decimal("20"),
        otv_rate=Decimal("10"),
    )
    header = SimpleNamespace(
        lines=[root, comp],
        header_discount_type="none",
        header_discount_value=None,
    )
    # Net 100, ÖTV %10 -> 10, KDV %20 (100+10)*0.2 = 22 -> toplam 132
    assert header_grand_total_inc_vat(header) == Decimal("132")
