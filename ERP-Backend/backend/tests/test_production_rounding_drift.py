"""Regresyon: oransal bileşen tüketiminde yuvarlama kayması olmamalı.

Bug (2026-06-29 gece E2E/HUNT1): required=10, planned=3 iken 1+1+1 kısmi teyit, her teyitte
need=quantize(10×1/3)=3.3333 → toplam 9.9999; COMPLETED'da bileşen 0.0001 eksik tüketildi
(hayalet stok). Düzeltme: kümülatif hedef oranının quantize'ı alınır → son teyitte tam tüketim.
"""
from __future__ import annotations

import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.production_service import ProductionService


@pytest.mark.asyncio
async def test_proportional_consumption_no_rounding_drift() -> None:
    session = MagicMock()
    svc = ProductionService(session, tenant_id=uuid.uuid4())

    comp_mat_id = uuid.uuid4()
    finished_mat_id = uuid.uuid4()
    uom_id = uuid.uuid4()
    wh_id = uuid.uuid4()

    component = SimpleNamespace(
        component_material_id=comp_mat_id,
        required_quantity=Decimal("10"),  # planned=3 için kümülatif hedef
        unit_of_measure_id=uom_id,
        issued_quantity=Decimal("0"),
    )
    order = SimpleNamespace(
        id=uuid.uuid4(),
        planned_quantity=Decimal("3"),
        confirmed_quantity=Decimal("0"),
        scrap_quantity=Decimal("0"),
        warehouse_id=wh_id,
        material_id=finished_mat_id,
        bom_header_id_snapshot=uuid.uuid4(),
        components=[component],
    )

    async def _get_by_id(mid: uuid.UUID):
        if mid == comp_mat_id:
            return SimpleNamespace(material_number="COMP", stock_management_enabled=True, allow_negative_stock=True)
        return SimpleNamespace(stock_management_enabled=True, stock_unit_of_measure_id=uom_id, base_unit_of_measure_id=uom_id)

    svc._mat_repo.get_by_id = AsyncMock(side_effect=_get_by_id)  # type: ignore[method-assign]
    svc._stock.fetch_balance_entity = AsyncMock(  # type: ignore[method-assign]
        return_value=SimpleNamespace(on_hand_quantity=Decimal("1000"), reserved_quantity=Decimal("0")),
    )
    moved: list = []

    async def _apply(movements, *, user_id, reference_id):
        moved.extend(m for m in movements if m[0] == "261")

    svc._stock.apply_internal_movements = AsyncMock(side_effect=_apply)  # type: ignore[method-assign]

    # 1+1+1 kısmi teyit simülasyonu: her çağrı öncesi confirmed_quantity'yi gerçekteki gibi artır.
    for i in range(3):
        order.confirmed_quantity = Decimal(str(i))  # bu teyitten ÖNCEKİ iyi-ürün toplamı
        await svc._post_confirm_movements(order, Decimal("1"), consumed_qty=Decimal("1"), user_id=None)

    total_261 = sum(m[2] for m in moved)
    # Kayma olmadan toplam tam required (10) olmalı; eski kodda 9.9999 idi.
    assert total_261 == Decimal("10.0000"), f"toplam 261 tüketimi {total_261}, beklenen 10.0000"
    assert component.issued_quantity == Decimal("10.0000")
