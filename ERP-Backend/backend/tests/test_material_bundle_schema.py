"""Malzeme bundle_type şema ve patch alan takibi."""

import uuid

import pytest
from pydantic import ValidationError

from app.schemas.bom import BomLineInput
from app.schemas.material import MaterialCreate, MaterialPatch


def test_material_create_bundle_type_uppercase() -> None:
    """Validator DYNAMIC/STATIC büyük harfe çevirir."""
    # MaterialCreate çok alan gerektirir — minimal geçerli örnek
    m = MaterialCreate(
        material_number="T-BUNDLE-1",
        name="Test Paket",
        material_type="finished_good",
        procurement_type="production",
        base_unit_of_measure_id="00000000-0000-4000-8000-000000000001",
        bundle_type="dynamic",
    )
    assert m.bundle_type == "DYNAMIC"


def test_material_create_rejects_invalid_bundle_type() -> None:
    with pytest.raises(ValidationError):
        MaterialCreate(
            material_number="T-BUNDLE-2",
            name="X",
            material_type="finished_good",
            procurement_type="production",
            base_unit_of_measure_id="00000000-0000-4000-8000-000000000001",
            bundle_type="INVALID",
        )


def test_material_create_assembly_duration_unit_normalized() -> None:
    m = MaterialCreate(
        material_number="T-ASM-1",
        name="Asm",
        material_type="finished_good",
        procurement_type="production",
        base_unit_of_measure_id="00000000-0000-4000-8000-000000000001",
        assembly_duration_unit="hour",
    )
    assert m.assembly_duration_unit == "HOUR"


def test_material_create_sales_discount_clamped_in_schema() -> None:
    with pytest.raises(ValidationError):
        MaterialCreate(
            material_number="T-DISC-1",
            name="D",
            material_type="finished_good",
            procurement_type="production",
            base_unit_of_measure_id="00000000-0000-4000-8000-000000000001",
            sales_discount_rate=101,
        )


def test_bom_line_input_accepts_unit_price_snapshot() -> None:
    uid = uuid.UUID("00000000-0000-4000-8000-000000000001")
    li = BomLineInput(
        line_number=1,
        component_material_id=uid,
        quantity="2",
        unit_of_measure_id=uid,
        unit_price_snapshot="10.5",
    )
    assert li.unit_price_snapshot is not None


def test_material_patch_bundle_type_model_fields_set() -> None:
    """PATCH'te bundle_type'ı sıfırlamak için gönderilen null model_fields_set'te olmalı."""
    empty = MaterialPatch()
    assert "bundle_type" not in empty.model_fields_set

    explicit_null = MaterialPatch(bundle_type=None)
    assert "bundle_type" in explicit_null.model_fields_set
    assert explicit_null.bundle_type is None

    set_static = MaterialPatch(bundle_type="STATIC")
    assert "bundle_type" in set_static.model_fields_set
    assert set_static.bundle_type == "STATIC"
