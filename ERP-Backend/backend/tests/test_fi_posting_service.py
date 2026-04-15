"""FiPostingService birim testleri (DB gerekmez)."""

from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock

import pytest

from app.services.fi_posting_service import FiPostingService


def test_fiscal_year_period() -> None:
    y, p = FiPostingService.fiscal_year_and_period(date(2025, 3, 15))
    assert y == 2025
    assert p == 3


def test_assert_local_balanced_ok() -> None:
    a = MagicMock()
    a.dc_indicator = "B"
    a.amount_local = Decimal("100.00")
    b = MagicMock()
    b.dc_indicator = "A"
    b.amount_local = Decimal("100.00")
    FiPostingService.assert_local_currency_balanced([a, b])


def test_assert_local_balanced_fail() -> None:
    a = MagicMock()
    a.dc_indicator = "B"
    a.amount_local = Decimal("100.00")
    b = MagicMock()
    b.dc_indicator = "A"
    b.amount_local = Decimal("99.00")
    with pytest.raises(ValueError, match="denge"):
        FiPostingService.assert_local_currency_balanced([a, b])
