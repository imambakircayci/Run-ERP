"""Üretim planı API şemaları — DB gerektirmeyen minimal doğrulama."""

from __future__ import annotations

from uuid import uuid4

from app.schemas.production import ProductionPlanNodeResponse, SalesOrderProductionPlanResponse


def test_sales_order_production_plan_response_empty() -> None:
    sid = uuid4()
    res = SalesOrderProductionPlanResponse(sales_order_id=sid, orders=[], tree=[])
    assert res.sales_order_id == sid
    assert res.tree == []


def test_production_plan_node() -> None:
    a = uuid4()
    b = uuid4()
    n = ProductionPlanNodeResponse(order_id=a, parent_production_order_id=None, children_ids=[b])
    assert n.children_ids == [b]
