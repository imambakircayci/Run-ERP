"""Malzeme birim (UoM) kullanım kapısı — `assert_uom_for_material`.

Bu kapı artık yalnız satışta değil; satınalma talebi/siparişi/mal kabul ve BOM
bileşen satırlarında da çağrılır (malzeme QA §6.3 tutarsızlık düzeltmesi). Burada
saf fonksiyon davranışı doğrulanır (DB gerektirmez).
"""

import uuid
from types import SimpleNamespace

import pytest

from app.core.exceptions import ERPException
from app.services.material_usage_guard import assert_uom_for_material


def _mat(**units):
    """base/sales/purchase/stock birim id'leriyle sahte malzeme."""
    defaults = {
        "material_number": "HM-000001",
        "name": "Test",
        "base_unit_of_measure_id": None,
        "sales_unit_of_measure_id": None,
        "purchase_unit_of_measure_id": None,
        "stock_unit_of_measure_id": None,
    }
    defaults.update(units)
    return SimpleNamespace(**defaults)


def test_accepts_base_unit() -> None:
    base = uuid.uuid4()
    # Malzemenin tanımlı birimi ile satır → sorun yok.
    assert_uom_for_material(_mat(base_unit_of_measure_id=base), base)


def test_accepts_any_defined_unit() -> None:
    base, purchase = uuid.uuid4(), uuid.uuid4()
    mat = _mat(base_unit_of_measure_id=base, purchase_unit_of_measure_id=purchase)
    # Satınalma birimi de tanımlı birimlerden biri → kabul.
    assert_uom_for_material(mat, purchase)


def test_rejects_foreign_unit() -> None:
    base, foreign = uuid.uuid4(), uuid.uuid4()
    with pytest.raises(ERPException) as exc:
        assert_uom_for_material(_mat(base_unit_of_measure_id=base), foreign)
    assert exc.value.status_code == 400


def test_noop_when_uom_none() -> None:
    # uom_id verilmezse (None) doğrulama atlanır.
    assert_uom_for_material(_mat(base_unit_of_measure_id=uuid.uuid4()), None)


def test_noop_when_material_none() -> None:
    assert_uom_for_material(None, uuid.uuid4())


def test_noop_when_no_defined_units() -> None:
    # Malzemenin hiç tanımlı birimi yoksa (valid boş) reddetme yapılmaz.
    assert_uom_for_material(_mat(), uuid.uuid4())
