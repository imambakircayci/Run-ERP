"""Satış paketi kopyalama: satırların id'siz, tüm alanlarıyla kopyalanması (pure)."""

import uuid
from decimal import Decimal

from app.schemas.sales_package import SalesPackageLineCreate
from app.services.sales_package_service import clone_line_inputs


def test_clone_copies_all_fields_in_order() -> None:
    mat = uuid.uuid4()
    uom = uuid.uuid4()
    src = [
        SalesPackageLineCreate(
            line_no=1,
            material_id=mat,
            quantity=Decimal("2"),
            uom_id=uom,
            unit_price=Decimal("10"),
            discount_percent=Decimal("5"),
            is_mandatory=True,
        ),
        SalesPackageLineCreate(
            line_no=2,
            material_id=mat,
            quantity=Decimal("1"),
            uom_id=uom,
            unit_price=None,
            discount_percent=Decimal("0"),
            is_mandatory=False,
        ),
    ]

    out = clone_line_inputs(src)

    assert len(out) == 2
    assert all(isinstance(o, SalesPackageLineCreate) for o in out)
    assert [o.line_no for o in out] == [1, 2]
    assert out[0].material_id == mat
    assert out[0].uom_id == uom
    assert out[0].unit_price == Decimal("10")
    assert out[0].discount_percent == Decimal("5")
    assert out[0].is_mandatory is True
    assert out[1].unit_price is None
    assert out[1].is_mandatory is False


def test_clone_empty() -> None:
    assert clone_line_inputs([]) == []
