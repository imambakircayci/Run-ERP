"""Satış paketi otomatik isim üretimi — sabit formül (pure)."""

from app.services.sales_package_service import build_auto_package_name


def test_empty_returns_default() -> None:
    assert build_auto_package_name([]) == "Paket"


def test_only_blanks_returns_default() -> None:
    assert build_auto_package_name(["  ", "", "\t"]) == "Paket"


def test_single_material() -> None:
    assert build_auto_package_name(["Masa"]) == "Masa"


def test_single_material_trimmed() -> None:
    assert build_auto_package_name(["  Masa  "]) == "Masa"


def test_two_materials() -> None:
    assert build_auto_package_name(["Masa", "Sandalye"]) == "Masa + 1 kalem"


def test_three_materials_extra_count() -> None:
    assert build_auto_package_name(["Masa", "Sandalye", "Kilim"]) == "Masa + 2 kalem"


def test_blanks_excluded_from_count() -> None:
    assert build_auto_package_name(["Masa", " ", "Kilim"]) == "Masa + 1 kalem"
