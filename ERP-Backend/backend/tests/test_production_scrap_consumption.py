"""ÜR-6 regresyon: fire (scrap) bileşen tüketimine (261) yansımalı, mamul girişi (131) yalnız iyi ürün.

Bug (2026-06-29 QA): `confirm_order` 261 bileşen çıkışını yalnız iyi-ürün miktarıyla bastığı için
ıskarta birimlerin tükettiği hammadde stoktan hiç düşmüyordu → bileşen stoğu sistematik fazla.
Düzeltme: bileşen tüketimi `good + scrap`, mamul girişi yalnız `good` üzerinden hesaplanır.
"""
from __future__ import annotations

import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.production_service import ProductionService


@pytest.mark.asyncio
async def test_scrap_is_consumed_from_components_but_not_finished_good() -> None:
    session = MagicMock()
    svc = ProductionService(session, tenant_id=uuid.uuid4())

    comp_mat_id = uuid.uuid4()
    finished_mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()

    component = SimpleNamespace(
        component_material_id=comp_mat_id,
        required_quantity=Decimal("10"),  # planlanan 10 mamul için 10 birim bileşen
        unit_of_measure_id=uom_id,
        issued_quantity=Decimal("0"),
    )
    order = SimpleNamespace(
        id=uuid.uuid4(),
        planned_quantity=Decimal("10"),
        confirmed_quantity=Decimal("0"),
        scrap_quantity=Decimal("0"),
        warehouse_id=wh_id,
        material_id=finished_mat_id,
        bom_header_id_snapshot=uuid.uuid4(),
        components=[component],
    )

    # Bileşen ve mamul: stok yönetimli, bol bakiye.
    async def _get_by_id(mid: uuid.UUID):
        if mid == comp_mat_id:
            return SimpleNamespace(
                material_number="COMP",
                stock_management_enabled=True,
                allow_negative_stock=False,
            )
        return SimpleNamespace(
            stock_management_enabled=True,
            stock_unit_of_measure_id=uom_id,
            base_unit_of_measure_id=uom_id,
        )

    svc._mat_repo.get_by_id = AsyncMock(side_effect=_get_by_id)  # type: ignore[method-assign]
    svc._stock.fetch_balance_entity = AsyncMock(  # type: ignore[method-assign]
        return_value=SimpleNamespace(on_hand_quantity=Decimal("1000"), reserved_quantity=Decimal("0")),
    )
    captured: dict = {}

    async def _apply(movements, *, user_id, reference_id):
        captured["movements"] = movements

    svc._stock.apply_internal_movements = AsyncMock(side_effect=_apply)  # type: ignore[method-assign]

    # 8 iyi ürün + 2 fire → bileşen 10 (good+scrap), mamul 8 (yalnız good).
    await svc._post_confirm_movements(
        order,
        Decimal("8"),
        consumed_qty=Decimal("10"),
        user_id=None,
    )

    movements = captured["movements"]
    by_type = {m[0]: m for m in movements}
    assert "261" in by_type and "131" in by_type
    # 261 bileşen çıkışı = required(10) * consumed(10)/planned(10) = 10
    assert by_type["261"][2] == Decimal("10.0000")
    # 131 mamul girişi = yalnız iyi ürün = 8
    assert by_type["131"][2] == Decimal("8")
    # issued_quantity gerçek tüketimi (good+scrap) yansıtır
    assert component.issued_quantity == Decimal("10.0000")
