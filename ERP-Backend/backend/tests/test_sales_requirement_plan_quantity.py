"""Sipariş ihtiyaç planı miktar kuralları (DB gerektirmez)."""

from __future__ import annotations

from decimal import Decimal

from app.services.sales_requirement_plan_service import suggested_purchase_quantity


def test_suggested_purchase_without_moq() -> None:
    assert suggested_purchase_quantity(Decimal("7.12345"), None) == Decimal("7.1234")


def test_suggested_purchase_with_larger_req_than_moq() -> None:
    assert suggested_purchase_quantity(Decimal("10"), Decimal("7")) == Decimal("10.0000")


def test_suggested_purchase_below_moq() -> None:
    assert suggested_purchase_quantity(Decimal("3"), Decimal("40")) == Decimal("40.0000")


def test_suggested_purchase_negative_req_treated_zero_with_moq() -> None:
    assert suggested_purchase_quantity(Decimal("-5"), Decimal("10")) == Decimal("10.0000")


def test_suggested_purchase_negative_req_without_moq() -> None:
    assert suggested_purchase_quantity(Decimal("-2"), None) == Decimal("0")


def test_suggested_purchase_zero_moq_behaves_like_no_moq() -> None:
    assert suggested_purchase_quantity(Decimal("5"), Decimal("0")) == Decimal("5.0000")
