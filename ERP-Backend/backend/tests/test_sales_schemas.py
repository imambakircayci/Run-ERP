"""Satış şema doğrulama (DB gerektirmez)."""

import uuid
from datetime import date
from decimal import Decimal

from app.schemas.sales import SalesOrderCreate, SalesOrderLineInput


def test_sales_order_create_accepts_delivery_policy() -> None:
    body = SalesOrderCreate(
        partner_id=uuid.UUID("550e8400-e29b-41d4-a716-446655440000"),
        order_date=date(2025, 1, 15),
        delivery_note_policy="NOT_USED",
        lines=[
            SalesOrderLineInput(
                material_id=uuid.UUID("550e8400-e29b-41d4-a716-446655440001"),
                unit_of_measure_id=uuid.UUID("550e8400-e29b-41d4-a716-446655440002"),
                quantity=Decimal("2"),
                unit_price=Decimal("10.5"),
            ),
        ],
    )
    assert body.delivery_note_policy == "NOT_USED"
    assert body.lines[0].quantity == Decimal("2")
