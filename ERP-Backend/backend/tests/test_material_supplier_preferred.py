"""Malzeme başına tek birincil tedarikçi kuralı (`_demote_other_preferred`).

Malzeme QA §6.15: servis, is_preferred=True set edildiğinde diğer birincil
bağlantıları geri almalı. Burada demote mantığı sahte repo ile doğrulanır
(DB gerektirmez).
"""

import uuid

import pytest
from types import SimpleNamespace

from app.services.material_supplier_service import MaterialSupplierService


class _FakeRepo:
    def __init__(self, rows):
        self._rows = rows

    async def list_for_material(self, material_id):
        return list(self._rows)

    async def update(self, row, payload):
        for k, v in payload.items():
            setattr(row, k, v)
        return row


def _svc(rows):
    # __init__ session'dan repo kurar; onu sahte repo ile değiştiriyoruz.
    svc = MaterialSupplierService.__new__(MaterialSupplierService)
    svc._repo = _FakeRepo(rows)
    return svc


@pytest.mark.asyncio
async def test_demote_leaves_only_kept_preferred() -> None:
    mat_id = uuid.uuid4()
    keep = SimpleNamespace(id=uuid.uuid4(), is_preferred=True)
    other1 = SimpleNamespace(id=uuid.uuid4(), is_preferred=True)
    other2 = SimpleNamespace(id=uuid.uuid4(), is_preferred=True)
    svc = _svc([keep, other1, other2])

    await svc._demote_other_preferred(mat_id, keep_link_id=keep.id)

    assert keep.is_preferred is True
    assert other1.is_preferred is False
    assert other2.is_preferred is False


@pytest.mark.asyncio
async def test_demote_noop_when_others_not_preferred() -> None:
    mat_id = uuid.uuid4()
    keep = SimpleNamespace(id=uuid.uuid4(), is_preferred=True)
    other = SimpleNamespace(id=uuid.uuid4(), is_preferred=False)
    svc = _svc([keep, other])

    await svc._demote_other_preferred(mat_id, keep_link_id=keep.id)

    assert keep.is_preferred is True
    assert other.is_preferred is False
