"""Satış paketi şema doğrulaması — durum enum, satır sınırları, partial update (pure)."""

import uuid

import pytest
from pydantic import ValidationError

from app.schemas.sales_package import (
    SalesPackageCreate,
    SalesPackageLineCreate,
    SalesPackageUpdate,
)

UID = uuid.UUID("00000000-0000-4000-8000-000000000001")


def test_status_normalized_lower() -> None:
    assert SalesPackageCreate(name="x", status="ACTIVE").status == "active"
    assert SalesPackageCreate(name="x", status="Passive").status == "passive"


def test_status_default_draft() -> None:
    assert SalesPackageCreate(name="x").status == "draft"


def test_invalid_status_rejected() -> None:
    with pytest.raises(ValidationError):
        SalesPackageCreate(name="x", status="archived")


def test_line_quantity_must_be_positive() -> None:
    with pytest.raises(ValidationError):
        SalesPackageLineCreate(line_no=1, material_id=UID, quantity=0, uom_id=UID)


def test_discount_percent_upper_bound() -> None:
    with pytest.raises(ValidationError):
        SalesPackageLineCreate(line_no=1, material_id=UID, quantity=1, uom_id=UID, discount_percent=101)


def test_update_partial_fields_set_tracked() -> None:
    empty = SalesPackageUpdate()
    assert "status" not in empty.model_fields_set
    assert "lines" not in empty.model_fields_set

    only_name = SalesPackageUpdate(name="Yeni")
    assert "name" in only_name.model_fields_set
    assert "lines" not in only_name.model_fields_set


def test_update_status_validator_allows_none_and_normalizes() -> None:
    assert SalesPackageUpdate().status is None
    assert SalesPackageUpdate(status="ACTIVE").status == "active"
