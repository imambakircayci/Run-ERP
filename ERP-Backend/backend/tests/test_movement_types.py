"""SAP uyumlu hareket türü kataloğu birim testleri."""

import pytest

from app.core.movement_types import (
    MOVEMENT_BY_CODE,
    MOVEMENT_CODES,
    MOVEMENT_TYPE_CATALOG,
    get_movement_def,
)


def test_catalog_codes_are_three_chars() -> None:
    for d in MOVEMENT_TYPE_CATALOG:
        assert len(d.code) == 3, d.code
        if d.reversal_code:
            assert len(d.reversal_code) == 3, d.reversal_code


def test_movement_codes_set_matches_catalog() -> None:
    assert MOVEMENT_CODES == frozenset(d.code for d in MOVEMENT_TYPE_CATALOG)
    assert MOVEMENT_BY_CODE.keys() == MOVEMENT_CODES


def test_get_movement_def_strips_whitespace() -> None:
    a = get_movement_def(" 101 ")
    b = get_movement_def("101")
    assert a == b
    assert a is not None
    assert a.code == "101"


def test_get_movement_def_unknown() -> None:
    assert get_movement_def("999") is None
    assert get_movement_def("") is None


@pytest.mark.parametrize(
    "code,expected_effect",
    [
        ("101", 1),
        ("102", -1),
        ("261", -1),
        ("301", -1),
        ("303", 1),
        ("304", -1),
        ("561", 1),
        ("603", 1),
        ("604", -1),
    ],
)
def test_stock_effect_examples(code: str, expected_effect: int) -> None:
    d = get_movement_def(code)
    assert d is not None
    assert d.stock_effect == expected_effect


def test_reversal_pairs_exist_in_catalog() -> None:
    for d in MOVEMENT_TYPE_CATALOG:
        if not d.reversal_code:
            continue
        rev = get_movement_def(d.reversal_code)
        assert rev is not None, f"missing reversal {d.reversal_code} for {d.code}"