"""BOM patch ve stok kontrol şemaları."""

import uuid
from decimal import Decimal

from app.schemas.bom import BomHeaderPatch, BomStockCheckLine, BomTreeNode


def test_bom_header_patch_accepts_material_id_and_dates() -> None:
    mid = uuid.uuid4()
    p = BomHeaderPatch(material_id=mid, revision_note="x", valid_from=None, valid_to=None)
    assert p.material_id == mid
    assert p.revision_note == "x"


def test_bom_stock_check_line_roundtrip() -> None:
    mid = uuid.uuid4()
    uid = uuid.uuid4()
    row = BomStockCheckLine(
        material_id=mid,
        material_number="M-1",
        material_name="Test",
        quantity_needed=Decimal("4"),
        available_quantity=Decimal("3"),
        sufficient=False,
        unit_of_measure_id=uid,
    )
    d = row.model_dump(mode="json")
    r2 = BomStockCheckLine.model_validate(d)
    assert r2.sufficient is False
    assert r2.quantity_needed == Decimal("4")


def test_bom_tree_node_critical_and_price() -> None:
    uid = uuid.uuid4()
    n = BomTreeNode(
        material_id=uuid.uuid4(),
        quantity=Decimal("1"),
        unit_of_measure_id=uid,
        scrap_rate=Decimal("0"),
        line_number=1,
        is_critical=True,
        unit_price_snapshot=Decimal("10"),
        children=[],
    )
    assert n.is_critical is True
    assert n.unit_price_snapshot == Decimal("10")
