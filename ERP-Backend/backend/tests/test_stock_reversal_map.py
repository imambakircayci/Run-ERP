"""Stok iptal hareketleri — orijinal tür eşlemesi (stock_service modül düzeyi)."""

from app.core.movement_types import MOVEMENT_TYPE_CATALOG
from app.services import stock_service as stock_service_module


def test_reversal_map_covers_all_reversal_codes() -> None:
    m = stock_service_module._REVERSAL_EXPECTS_ORIGINAL
    for d in MOVEMENT_TYPE_CATALOG:
        if d.reversal_code:
            assert d.reversal_code in m
            assert m[d.reversal_code] == d.code


def test_102_expects_101() -> None:
    assert stock_service_module._REVERSAL_EXPECTS_ORIGINAL["102"] == "101"


def test_302_expects_301() -> None:
    assert stock_service_module._REVERSAL_EXPECTS_ORIGINAL["302"] == "301"


def test_304_expects_303() -> None:
    assert stock_service_module._REVERSAL_EXPECTS_ORIGINAL["304"] == "303"
