"""Sipariş durum kodu — teslim / fatura önceliği (birim test, DB yok)."""

from __future__ import annotations

from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.services.sales_order_flow_status import order_status_from_stock_managed_lines


def _line(*, q: str, d: str = "0", inv: str = "0") -> SimpleNamespace:
    return SimpleNamespace(quantity=Decimal(q), delivered_quantity=Decimal(d), invoiced_quantity=Decimal(inv))


def test_no_lines_confirmed() -> None:
    assert order_status_from_stock_managed_lines([]) == "CONFIRMED"


def test_partial_delivery() -> None:
    lines = [_line(q="10", d="3")]
    assert order_status_from_stock_managed_lines(lines) == "PARTIALLY_DELIVERED"


def test_full_delivery_not_invoiced() -> None:
    lines = [_line(q="10", d="10")]
    assert order_status_from_stock_managed_lines(lines) == "DELIVERED"


def test_partial_invoice_overrides_delivery() -> None:
    lines = [_line(q="10", d="10", inv="4")]
    assert order_status_from_stock_managed_lines(lines) == "PARTIALLY_INVOICED"


def test_full_invoice() -> None:
    lines = [_line(q="10", d="10", inv="10")]
    assert order_status_from_stock_managed_lines(lines) == "INVOICED"


def test_invoice_priority_when_partial_delivery() -> None:
    """Kısmi teslim + kısmi fatura: fatura durumu öncelikli."""
    lines = [_line(q="10", d="5", inv="2")]
    assert order_status_from_stock_managed_lines(lines) == "PARTIALLY_INVOICED"


@pytest.mark.parametrize(
    ("lines", "expected"),
    [
        ([_line(q="10", d="0", inv="0")], "CONFIRMED"),
        ([_line(q="10", d="1", inv="0")], "PARTIALLY_DELIVERED"),
        ([_line(q="10", d="10", inv="0")], "DELIVERED"),
        ([_line(q="10", d="10", inv="9")], "PARTIALLY_INVOICED"),
        ([_line(q="10", d="10", inv="10")], "INVOICED"),
    ],
)
def test_status_table(lines: list, expected: str) -> None:
    assert order_status_from_stock_managed_lines(lines) == expected
