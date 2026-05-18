"""Şema doğrulama — satış kaynaklı planlı üretim toplu serbest bırakma."""

from __future__ import annotations

from uuid import uuid4

from app.schemas.production import (
    PlannedSalesProductionOrderReleaseFailure,
    PlannedSalesProductionOrdersReleaseBody,
    PlannedSalesProductionOrdersReleaseResponse,
)


def test_release_body_min_length() -> None:
    oid = uuid4()
    body = PlannedSalesProductionOrdersReleaseBody(order_ids=[oid])
    assert body.order_ids == [oid]


def test_release_response_empty() -> None:
    res = PlannedSalesProductionOrdersReleaseResponse(released=[], failed=[])
    assert res.released == []
    assert res.failed == []


def test_release_failure_row() -> None:
    oid = uuid4()
    f = PlannedSalesProductionOrderReleaseFailure(order_id=oid, detail="test")
    assert f.order_id == oid


def test_release_response_with_failure_only() -> None:
    res = PlannedSalesProductionOrdersReleaseResponse(
        released=[],
        failed=[PlannedSalesProductionOrderReleaseFailure(order_id=uuid4(), detail="x")],
    )
    assert len(res.failed) == 1
