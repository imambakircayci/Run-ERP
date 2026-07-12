"""Satış paketi belge numarası: PKG-YYYY-NNNNNN biçimi ve sıra mantığı (pure)."""

from app.core.procurement_document_number import max_numeric_suffix, procurement_doc_number
from app.services.sales_package_service import PACKAGE_NUMBER_PREFIX


def test_package_number_format() -> None:
    assert procurement_doc_number(PACKAGE_NUMBER_PREFIX, 2026, 1) == "PKG-2026-000001"
    assert procurement_doc_number("PKG", 2026, 42) == "PKG-2026-000042"
    assert procurement_doc_number("pkg", 2026, 999999) == "PKG-2026-999999"


def test_next_suffix_from_existing() -> None:
    existing = [
        "PKG-2026-000001",
        "PKG-2026-000007",
        "PKG-2025-000099",
        None,
        "SAT-2026-000005",
    ]
    prefix = "PKG-2026-"
    assert max_numeric_suffix(existing, prefix) == 7
    nxt = procurement_doc_number("PKG", 2026, max_numeric_suffix(existing, prefix) + 1)
    assert nxt == "PKG-2026-000008"


def test_first_number_when_empty() -> None:
    assert max_numeric_suffix([], "PKG-2026-") == 0
    assert procurement_doc_number("PKG", 2026, 1) == "PKG-2026-000001"
