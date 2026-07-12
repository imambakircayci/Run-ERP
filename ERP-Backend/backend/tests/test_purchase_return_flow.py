"""Satınalma iade faturası akışı (servis katmanı, mock'lu).

Kapsam:
- ``returnable_source`` — kalan iade tavanı hesaplaması ve red kuralları.
- ``create_and_post_return`` — tam iade, kısmi iade, cap aşılması ve mükerrer fatura no (kind=RETURN_INV).
- Voucher tarafı: ``SUPPLIER_PURCHASE_RETURN_INVOICE`` borç (debit) yönü ve tedarikçi rolü.
- ``delete_return`` — voucher iptal+sil + 122'yi 123 ile geri al + başlığı sil.
- Kaynak SAF silme kilitleri (``has_active_returns``).
- 122 / 123 hareket kataloğu varlığı.
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ERPException
from app.core.movement_types import get_movement_def
from app.core.procurement_constants import (
    INVOICE_DOC_PREFIX_RETURN,
    RECEIPT_DOC_PREFIX_RETURN,
    RECEIPT_KIND_RETURN,
    RECEIPT_KIND_RETURN_INVOICE_ONLY,
    RECEIPT_KIND_STANDARD,
)
from app.schemas.procurement import PurchaseReturnCreate, PurchaseReturnLineCreate
from app.services import voucher_entry_service as vse
from app.services.purchase_receipt_service import (
    PURCHASE_RETURN_LINE_REF,
    PurchaseReceiptService,
)


# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------


def _make_source_saf(
    *,
    src_id: uuid.UUID,
    partner_id: uuid.UUID,
    warehouse_id: uuid.UUID,
    line_specs: list[tuple[uuid.UUID, uuid.UUID, uuid.UUID, Decimal, Decimal, Decimal, Decimal]],
    status: str = "posted",
    kind: str = RECEIPT_KIND_STANDARD,
    supplier_invoice_no: str | None = "SUP-001",
) -> SimpleNamespace:
    """Test-friendly source SAF mock'u oluşturur.

    line_specs öğesi: (line_id, material_id, uom_id, quantity, unit_price, vat%, otv%)
    """
    lines = []
    for line_no, (lid, mid, uid, qty, up, vat, otv) in enumerate(line_specs, start=1):
        lines.append(
            SimpleNamespace(
                id=lid,
                header_id=src_id,
                line_no=line_no,
                material_id=mid,
                unit_of_measure_id=uid,
                quantity=qty,
                unit_price=up,
                supplier_invoice_unit_price=None,
                line_amount=(qty * up).quantize(Decimal("0.0001")),
                vat_rate_percent=vat,
                additional_tax_rate_percent=otv,
                supplier_invoice_vat_rate_percent=None,
                supplier_invoice_additional_tax_rate_percent=None,
                purchase_order_line_id=None,
                stock_movement_id=uuid.uuid4(),
                source_purchase_receipt_line_id=None,
                branch_id=None,
                warehouse_id=warehouse_id,
            )
        )
    return SimpleNamespace(
        id=src_id,
        partner_id=partner_id,
        status=status,
        kind=kind,
        currency_code="TRY",
        supplier_purchase_invoice_no=supplier_invoice_no,
        supplier_purchase_invoice_group_id=None,
        supplier_purchase_invoice_primary_receipt_id=None,
        supplier_invoice_date=date(2026, 5, 1),
        receipt_date=date(2026, 5, 1),
        created_at=None,
        document_no="MAK-2026-000001",
        purchase_invoice_document_no="SAF-2026-000001",
        lines=lines,
    )


def _build_service(*, tenant_id: uuid.UUID | None = None) -> tuple[PurchaseReceiptService, MagicMock]:
    """`PurchaseReceiptService` ve test session mock'unu hazırlar."""
    session = MagicMock()
    session.execute = AsyncMock()
    session.add = MagicMock()
    session.delete = AsyncMock()
    session.flush = AsyncMock()
    svc = PurchaseReceiptService(session, tenant_id=tenant_id or uuid.uuid4())
    return svc, session


class _ScalarRows:
    def __init__(self, rows: list[SimpleNamespace]) -> None:
        self._rows = rows

    def scalars(self) -> "_ScalarRows":
        return self

    def all(self) -> list[SimpleNamespace]:
        return self._rows


# ---------------------------------------------------------------------------
# Hareket kataloğu (122 / 123)
# ---------------------------------------------------------------------------


def test_movement_catalog_has_122_and_123_pair() -> None:
    d122 = get_movement_def("122")
    d123 = get_movement_def("123")
    assert d122 is not None and d123 is not None
    assert d122.stock_effect == -1
    assert d123.stock_effect == 1
    assert d122.reversal_code == "123"
    assert d123.reversal_code is None


# ---------------------------------------------------------------------------
# MAP / fiyat geçmişi yeniden hesaplama
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_refresh_material_purchase_aggregates_rebuilds_map_history_chronologically() -> None:
    svc, session = _build_service()
    material_id = uuid.uuid4()
    material = SimpleNamespace(
        id=material_id,
        purchase_price=Decimal("75"),
        average_purchase_unit_price=None,
        last_purchase_unit_price=None,
        last_purchase_at=None,
    )
    session.get = AsyncMock(return_value=material)

    rows = [
        SimpleNamespace(
            id=uuid.UUID("00000000-0000-0000-0000-000000000001"),
            quantity=Decimal("10"),
            unit_price=Decimal("100"),
            moving_average_unit_price=None,
            created_at=date(2026, 5, 1),
        ),
        SimpleNamespace(
            id=uuid.UUID("00000000-0000-0000-0000-000000000002"),
            quantity=Decimal("10"),
            unit_price=Decimal("200"),
            moving_average_unit_price=None,
            created_at=date(2026, 5, 3),
        ),
        SimpleNamespace(
            id=uuid.UUID("00000000-0000-0000-0000-000000000003"),
            quantity=Decimal("-5"),
            unit_price=Decimal("100"),
            moving_average_unit_price=None,
            created_at=date(2026, 5, 4),
        ),
    ]
    session.execute = AsyncMock(return_value=_ScalarRows(rows))

    await svc._refresh_material_purchase_aggregates({material_id})

    assert rows[0].moving_average_unit_price == Decimal("100.0000")
    assert rows[1].moving_average_unit_price == Decimal("150.0000")
    assert rows[2].moving_average_unit_price == Decimal("166.6667")
    assert material.average_purchase_unit_price == float(Decimal("166.6667"))
    assert material.last_purchase_unit_price == float(Decimal("200"))
    assert material.last_purchase_at == date(2026, 5, 3)


# ---------------------------------------------------------------------------
# returnable_source: cap hesabı + red kuralları
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_returnable_source_calculates_remaining_caps() -> None:
    svc, _ = _build_service()
    src_id = uuid.uuid4()
    partner_id = uuid.uuid4()
    wh_id = uuid.uuid4()
    l1_id, l2_id = uuid.uuid4(), uuid.uuid4()

    src = _make_source_saf(
        src_id=src_id,
        partner_id=partner_id,
        warehouse_id=wh_id,
        line_specs=[
            (l1_id, uuid.uuid4(), uuid.uuid4(), Decimal("10"), Decimal("100"), Decimal("20"), Decimal("0")),
            (l2_id, uuid.uuid4(), uuid.uuid4(), Decimal("4"), Decimal("50"), Decimal("20"), Decimal("0")),
        ],
    )

    svc._header_repo.get_with_lines = AsyncMock(return_value=src)  # type: ignore[method-assign]
    svc.ensure_header_document_numbers = AsyncMock()  # type: ignore[method-assign]
    svc._header_repo.cumulative_returned_qty_by_source_line = AsyncMock(  # type: ignore[method-assign]
        return_value={l1_id: Decimal("3")},
    )

    out = await svc.returnable_source(src_id)

    assert out.source_purchase_receipt_id == src_id
    assert out.partner_id == partner_id
    assert out.currency_code == "TRY"
    assert len(out.lines) == 2
    assert all(ln.warehouse_id == wh_id for ln in out.lines)
    by_id = {ln.source_purchase_receipt_line_id: ln for ln in out.lines}
    assert by_id[l1_id].invoiced_quantity == Decimal("10")
    assert by_id[l1_id].already_returned_quantity == Decimal("3")
    assert by_id[l1_id].remaining_quantity == Decimal("7")
    assert by_id[l2_id].invoiced_quantity == Decimal("4")
    assert by_id[l2_id].already_returned_quantity == Decimal("0")
    assert by_id[l2_id].remaining_quantity == Decimal("4")


@pytest.mark.asyncio
async def test_returnable_source_rejects_non_standard_kind() -> None:
    svc, _ = _build_service()
    src = _make_source_saf(
        src_id=uuid.uuid4(),
        partner_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        line_specs=[(uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), Decimal("1"), Decimal("1"), Decimal("0"), Decimal("0"))],
        kind=RECEIPT_KIND_RETURN,
    )
    svc._header_repo.get_with_lines = AsyncMock(return_value=src)  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.returnable_source(src.id)

    assert exc.value.status_code == 400
    assert "standart" in (exc.value.detail or "").lower()


@pytest.mark.asyncio
async def test_returnable_source_rejects_return_inv_kind() -> None:
    svc, _ = _build_service()
    src = _make_source_saf(
        src_id=uuid.uuid4(),
        partner_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        line_specs=[(uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), Decimal("1"), Decimal("1"), Decimal("0"), Decimal("0"))],
        kind=RECEIPT_KIND_RETURN_INVOICE_ONLY,
    )
    svc._header_repo.get_with_lines = AsyncMock(return_value=src)  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.returnable_source(src.id)

    assert exc.value.status_code == 400
    assert "standart" in (exc.value.detail or "").lower()


@pytest.mark.asyncio
async def test_returnable_source_rejects_when_no_supplier_invoice() -> None:
    svc, _ = _build_service()
    src = _make_source_saf(
        src_id=uuid.uuid4(),
        partner_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        line_specs=[(uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), Decimal("1"), Decimal("1"), Decimal("0"), Decimal("0"))],
        supplier_invoice_no=None,
    )
    svc._header_repo.get_with_lines = AsyncMock(return_value=src)  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.returnable_source(src.id)

    assert exc.value.status_code == 400
    assert "tedarikçi" in (exc.value.detail or "").lower()


# ---------------------------------------------------------------------------
# create_and_post_return: tam ve kısmi iade + cap + duplicate fatura no
# ---------------------------------------------------------------------------


def _patch_service_for_return(
    svc: PurchaseReceiptService,
    *,
    src: SimpleNamespace,
    cumulative: dict[uuid.UUID, Decimal] | None = None,
    existing_returns: list[SimpleNamespace] | None = None,
) -> None:
    # Çoklu-kaynak iade akışı: oluşturulan RETURN_INV başlığı flush sonrası
    # `get_with_lines` ile yeniden yüklenir. Mock; kaynak id için src, aksi halde
    # session'a eklenmiş son RETURN_INV başlığını döndürür.
    async def _get_with_lines(hid):  # noqa: ANN001
        if hid == src.id:
            return src
        for call in reversed(svc._session.add.call_args_list):  # type: ignore[attr-defined]
            obj = call.args[0]
            if getattr(obj, "kind", None) == RECEIPT_KIND_RETURN_INVOICE_ONLY:
                return obj
        return src

    svc._header_repo.get_with_lines = AsyncMock(side_effect=_get_with_lines)  # type: ignore[method-assign]
    svc._header_repo.list_by_ids_with_lines = AsyncMock(return_value=[src])  # type: ignore[method-assign]
    svc._wh_repo.get_by_id = AsyncMock(  # type: ignore[method-assign]
        return_value=SimpleNamespace(id=uuid.uuid4(), is_active=True, branch_id=None),
    )
    svc._header_repo.cumulative_returned_qty_by_source_line = AsyncMock(  # type: ignore[method-assign]
        return_value=cumulative or {},
    )
    svc._header_repo.list_returns_referencing_source_header = AsyncMock(  # type: ignore[method-assign]
        return_value=existing_returns or [],
    )
    svc._partner_repo.get_by_id = AsyncMock(  # type: ignore[method-assign]
        return_value=SimpleNamespace(id=src.partner_id, is_supplier=True, is_customer=False),
    )
    svc._assign_mak_document_number = AsyncMock()  # type: ignore[method-assign]
    svc.ensure_saf_document_number = AsyncMock()  # type: ignore[method-assign]
    svc._post_purchase_return_lines = AsyncMock()  # type: ignore[method-assign]
    svc._register_supplier_return_voucher = AsyncMock()  # type: ignore[method-assign]


@pytest.mark.asyncio
async def test_create_and_post_return_full_flow_calls_stock_voucher_and_numbering() -> None:
    svc, session = _build_service()
    src_id = uuid.uuid4()
    partner_id = uuid.uuid4()
    wh_id = uuid.uuid4()
    l1_id = uuid.uuid4()
    src = _make_source_saf(
        src_id=src_id,
        partner_id=partner_id,
        warehouse_id=wh_id,
        line_specs=[(l1_id, uuid.uuid4(), uuid.uuid4(), Decimal("5"), Decimal("100"), Decimal("20"), Decimal("0"))],
    )
    _patch_service_for_return(svc, src=src)

    body = PurchaseReturnCreate(
        source_purchase_receipt_id=src_id,
        receipt_date=date(2026, 5, 3),
        invoice_date=date(2026, 5, 3),
        supplier_purchase_invoice_no="IADE-001",
        lines=[PurchaseReturnLineCreate(source_purchase_receipt_line_id=l1_id, quantity=Decimal("5"))],
    )

    user_id = uuid.uuid4()
    out = await svc.create_and_post_return(body, user_id=user_id)

    # Yeni iade başlığı RETURN_INV (ayrı MIA belge no yok).
    added_objs = [c.args[0] for c in session.add.call_args_list]
    assert any(getattr(obj, "kind", None) == RECEIPT_KIND_RETURN_INVOICE_ONLY for obj in added_objs)
    header = next(
        obj for obj in added_objs if getattr(obj, "kind", None) == RECEIPT_KIND_RETURN_INVOICE_ONLY
    )
    assert header.source_purchase_receipt_id == src_id
    assert header.partner_id == partner_id
    assert header.created_by == user_id

    return_lines = [obj for obj in added_objs if getattr(obj, "source_purchase_receipt_line_id", None) == l1_id]
    assert return_lines and all(getattr(x, "warehouse_id", None) == wh_id for x in return_lines)

    svc._assign_mak_document_number.assert_not_awaited()  # type: ignore[union-attr]
    svc._post_purchase_return_lines.assert_awaited_once()  # type: ignore[union-attr]
    svc._register_supplier_return_voucher.assert_awaited_once()  # type: ignore[union-attr]
    svc.ensure_saf_document_number.assert_awaited_once_with(header)  # type: ignore[union-attr]
    assert out is not None


@pytest.mark.asyncio
async def test_create_and_post_return_partial_uses_remaining_cap() -> None:
    """Aynı SAF için ikinci kez kısmi iade — cap kalan miktara göre düşülür."""
    svc, _ = _build_service()
    src_id = uuid.uuid4()
    l1_id = uuid.uuid4()
    src = _make_source_saf(
        src_id=src_id,
        partner_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        line_specs=[(l1_id, uuid.uuid4(), uuid.uuid4(), Decimal("10"), Decimal("100"), Decimal("20"), Decimal("0"))],
    )
    _patch_service_for_return(svc, src=src, cumulative={l1_id: Decimal("4")})

    body = PurchaseReturnCreate(
        source_purchase_receipt_id=src_id,
        receipt_date=date(2026, 5, 3),
        invoice_date=date(2026, 5, 3),
        supplier_purchase_invoice_no="IADE-002",
        lines=[PurchaseReturnLineCreate(source_purchase_receipt_line_id=l1_id, quantity=Decimal("6"))],
    )

    out = await svc.create_and_post_return(body, user_id=None)
    assert out is not None
    svc._post_purchase_return_lines.assert_awaited_once()  # type: ignore[union-attr]


@pytest.mark.asyncio
async def test_create_and_post_return_blocks_when_cap_exceeded() -> None:
    svc, session = _build_service()
    src_id = uuid.uuid4()
    l1_id = uuid.uuid4()
    src = _make_source_saf(
        src_id=src_id,
        partner_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        line_specs=[(l1_id, uuid.uuid4(), uuid.uuid4(), Decimal("5"), Decimal("100"), Decimal("20"), Decimal("0"))],
    )
    _patch_service_for_return(svc, src=src, cumulative={l1_id: Decimal("3")})

    body = PurchaseReturnCreate(
        source_purchase_receipt_id=src_id,
        receipt_date=date(2026, 5, 3),
        invoice_date=date(2026, 5, 3),
        supplier_purchase_invoice_no="IADE-CAP-AŞAR",
        lines=[PurchaseReturnLineCreate(source_purchase_receipt_line_id=l1_id, quantity=Decimal("3"))],
    )

    with pytest.raises(ERPException) as exc:
        await svc.create_and_post_return(body, user_id=None)

    assert exc.value.status_code == 409
    assert "kalan" in (exc.value.detail or "").lower()
    svc._post_purchase_return_lines.assert_not_awaited()  # type: ignore[union-attr]
    svc._register_supplier_return_voucher.assert_not_awaited()  # type: ignore[union-attr]
    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_create_and_post_return_blocks_duplicate_supplier_invoice_no() -> None:
    svc, _ = _build_service()
    src_id = uuid.uuid4()
    l1_id = uuid.uuid4()
    src = _make_source_saf(
        src_id=src_id,
        partner_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        line_specs=[(l1_id, uuid.uuid4(), uuid.uuid4(), Decimal("5"), Decimal("100"), Decimal("20"), Decimal("0"))],
    )
    existing = SimpleNamespace(
        id=uuid.uuid4(),
        supplier_purchase_invoice_no=" iade-007 ",
    )
    _patch_service_for_return(svc, src=src, existing_returns=[existing])

    body = PurchaseReturnCreate(
        source_purchase_receipt_id=src_id,
        receipt_date=date(2026, 5, 3),
        invoice_date=date(2026, 5, 3),
        supplier_purchase_invoice_no="IADE-007",
        lines=[PurchaseReturnLineCreate(source_purchase_receipt_line_id=l1_id, quantity=Decimal("1"))],
    )

    with pytest.raises(ERPException) as exc:
        await svc.create_and_post_return(body, user_id=None)

    assert exc.value.status_code == 409
    assert "kayıtlı" in (exc.value.detail or "").lower()


@pytest.mark.asyncio
async def test_create_and_post_return_blocks_when_source_not_posted() -> None:
    svc, _ = _build_service()
    src_id = uuid.uuid4()
    l1_id = uuid.uuid4()
    src = _make_source_saf(
        src_id=src_id,
        partner_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        line_specs=[(l1_id, uuid.uuid4(), uuid.uuid4(), Decimal("1"), Decimal("1"), Decimal("0"), Decimal("0"))],
        status="draft",
    )
    _patch_service_for_return(svc, src=src)

    body = PurchaseReturnCreate(
        source_purchase_receipt_id=src_id,
        receipt_date=date(2026, 5, 3),
        invoice_date=date(2026, 5, 3),
        supplier_purchase_invoice_no="IADE-DRAFT",
        lines=[PurchaseReturnLineCreate(source_purchase_receipt_line_id=l1_id, quantity=Decimal("1"))],
    )

    with pytest.raises(ERPException) as exc:
        await svc.create_and_post_return(body, user_id=None)

    assert exc.value.status_code == 400
    assert "post" in (exc.value.detail or "").lower()


# ---------------------------------------------------------------------------
# Voucher tarafı: sınıflandırma ve yön
# ---------------------------------------------------------------------------


def test_supplier_purchase_return_invoice_in_partner_family_and_debit_side() -> None:
    assert "SUPPLIER_PURCHASE_RETURN_INVOICE" in vse._PARTNER_FAMILY_TYPES
    assert "SUPPLIER_PURCHASE_RETURN_INVOICE" in vse._DEBIT_SIDE_TYPES
    # PI alacak (CA yönü), iade borç — seri koduyla (PRI) ayrılır.
    assert "SUPPLIER_PURCHASE_RETURN_INVOICE" not in vse._CREDIT_SIDE_TYPES
    assert "SUPPLIER_PURCHASE_INVOICE" in vse._CREDIT_SIDE_TYPES
    assert "SUPPLIER_PURCHASE_INVOICE" not in vse._DEBIT_SIDE_TYPES


def test_validate_supplier_purchase_return_invoice_requires_partner() -> None:
    with pytest.raises(ValueError, match=r"[Cc]ari"):
        vse._validate_voucher_rules(
            "SUPPLIER_PURCHASE_RETURN_INVOICE",
            partner_id=None,
            cash_journal_id=None,
            bank_account_id=None,
            counter_bank_account_id=None,
            expense_settlement_type=None,
            virman_from_bank=None,
        )
    vse._validate_voucher_rules(
        "SUPPLIER_PURCHASE_RETURN_INVOICE",
        partner_id=uuid.uuid4(),
        cash_journal_id=None,
        bank_account_id=None,
        counter_bank_account_id=None,
        expense_settlement_type=None,
        virman_from_bank=None,
    )


def test_synthetic_voucher_lines_supplier_return_uses_debit_description() -> None:
    lines = vse._synthetic_voucher_lines(
        voucher_type="SUPPLIER_PURCHASE_RETURN_INVOICE",
        partner_id=uuid.uuid4(),
        counterparty_partner_id=None,
        cash_trans_type_num=None,
        counter_bank_account_id=None,
        expense_settlement_type=None,
        amount_local=Decimal("100"),
    )
    assert len(lines) == 1
    assert "iade" in (lines[0].description or "").lower()
    assert "borç" in (lines[0].description or "").lower()


# ---------------------------------------------------------------------------
# delete_return: voucher iptal+sil + 122 -> 123 + header sil
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "return_kind",
    [RECEIPT_KIND_RETURN, RECEIPT_KIND_RETURN_INVOICE_ONLY],
)
async def test_delete_return_cancels_voucher_reverses_122_and_deletes_header(
    monkeypatch: pytest.MonkeyPatch,
    return_kind: str,
) -> None:
    svc, session = _build_service()
    voucher_id = uuid.uuid4()
    movement_a = uuid.uuid4()
    movement_b = uuid.uuid4()
    line_a = SimpleNamespace(id=uuid.uuid4(), line_no=1, material_id=uuid.uuid4(), stock_movement_id=movement_a)
    line_b = SimpleNamespace(id=uuid.uuid4(), line_no=2, material_id=uuid.uuid4(), stock_movement_id=movement_b)
    header = SimpleNamespace(
        id=uuid.uuid4(),
        status="posted",
        kind=return_kind,
        lines=[line_a, line_b],
    )

    svc._header_repo.get_with_lines = AsyncMock(return_value=header)  # type: ignore[method-assign]
    svc._voucher_ids_for_supplier_purchase_return_invoice = AsyncMock(return_value=[voucher_id])  # type: ignore[method-assign]
    svc._stock.reverse_purchase_return_122 = AsyncMock()  # type: ignore[method-assign]
    svc._refresh_material_purchase_aggregates = AsyncMock()  # type: ignore[method-assign]

    cancel_mock = AsyncMock()
    delete_mock = AsyncMock()

    class FakeVoucherEntryService:
        def __init__(self, _session):
            pass

        async def cancel(self, vid: uuid.UUID):
            await cancel_mock(vid)

        async def delete_voucher(self, vid: uuid.UUID):
            await delete_mock(vid)

    import app.services.purchase_receipt_service as purchase_receipt_service_module

    monkeypatch.setattr(purchase_receipt_service_module, "VoucherEntryService", FakeVoucherEntryService)

    user_id = uuid.uuid4()
    await svc.delete_return(header.id, user_id=user_id)

    cancel_mock.assert_awaited_once_with(voucher_id)
    delete_mock.assert_awaited_once_with(voucher_id)
    assert svc._stock.reverse_purchase_return_122.await_count == 2  # type: ignore[union-attr]
    awaited_movement_ids = {
        c.kwargs["original_movement_122_id"]
        for c in svc._stock.reverse_purchase_return_122.await_args_list  # type: ignore[union-attr]
    }
    assert awaited_movement_ids == {movement_a, movement_b}
    session.delete.assert_awaited_once_with(header)


@pytest.mark.asyncio
async def test_delete_return_rejects_when_kind_not_return() -> None:
    svc, _ = _build_service()
    header = SimpleNamespace(
        id=uuid.uuid4(),
        status="posted",
        kind=RECEIPT_KIND_STANDARD,
        lines=[],
    )
    svc._header_repo.get_with_lines = AsyncMock(return_value=header)  # type: ignore[method-assign]
    svc._stock.reverse_purchase_return_122 = AsyncMock()  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.delete_return(header.id, user_id=None)

    assert exc.value.status_code == 400
    assert "iade" in (exc.value.detail or "").lower()
    svc._stock.reverse_purchase_return_122.assert_not_awaited()  # type: ignore[union-attr]


# ---------------------------------------------------------------------------
# Kaynak SAF silme kilitleri (has_active_returns)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_delete_posted_blocks_when_active_returns_exist() -> None:
    svc, session = _build_service()
    receipt_id = uuid.uuid4()
    header = SimpleNamespace(
        id=receipt_id,
        status="posted",
        kind=RECEIPT_KIND_STANDARD,
        lines=[
            SimpleNamespace(
                id=uuid.uuid4(),
                line_no=1,
                material_id=uuid.uuid4(),
                stock_movement_id=uuid.uuid4(),
                purchase_order_line_id=None,
                quantity=Decimal("1"),
            )
        ],
    )
    svc._header_repo.get_with_lines = AsyncMock(return_value=header)  # type: ignore[method-assign]
    svc._has_supplier_purchase_invoice_lock = AsyncMock(return_value=False)  # type: ignore[method-assign]
    svc._header_repo.has_active_returns = AsyncMock(return_value=True)  # type: ignore[method-assign]
    svc._stock.reverse_goods_receipt_101 = AsyncMock()  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.delete_posted(receipt_id, user_id=uuid.uuid4())

    assert exc.value.status_code == 409
    assert "iade" in (exc.value.detail or "").lower()
    svc._stock.reverse_goods_receipt_101.assert_not_awaited()  # type: ignore[union-attr]
    session.delete.assert_not_called()


@pytest.mark.asyncio
async def test_delete_supplier_purchase_invoice_blocks_when_active_returns_exist() -> None:
    svc, _ = _build_service()
    receipt_id = uuid.uuid4()
    header = SimpleNamespace(
        id=receipt_id,
        status="posted",
        kind=RECEIPT_KIND_STANDARD,
        supplier_purchase_invoice_no="SUP-1",
        purchase_invoice_document_no="SAF-2026-1",
        supplier_purchase_invoice_group_id=None,
        supplier_purchase_invoice_primary_receipt_id=None,
        lines=[],
    )
    svc._header_repo.get_with_lines = AsyncMock(return_value=header)  # type: ignore[method-assign]
    svc._header_repo.has_active_returns = AsyncMock(return_value=True)  # type: ignore[method-assign]
    svc._voucher_ids_for_supplier_purchase_invoice = AsyncMock(return_value=[uuid.uuid4()])  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.delete_supplier_purchase_invoice(receipt_id)

    assert exc.value.status_code == 409
    assert "iade" in (exc.value.detail or "").lower()


# ---------------------------------------------------------------------------
# Belge prefiksleri (MIA / SAFI)
# ---------------------------------------------------------------------------


def test_receipt_kind_and_doc_prefixes_are_consistent() -> None:
    assert RECEIPT_KIND_RETURN == "RETURN"
    assert RECEIPT_KIND_RETURN_INVOICE_ONLY == "RETURN_INV"
    assert RECEIPT_KIND_STANDARD == "STANDARD"
    assert RECEIPT_DOC_PREFIX_RETURN == "MIA"
    assert INVOICE_DOC_PREFIX_RETURN == "SAFI"


# ---------------------------------------------------------------------------
# 122 stok hareketi: post + reverse
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_post_purchase_return_122_uses_122_movement_type() -> None:
    from app.services.stock_service import StockService

    session = MagicMock()
    captured: dict[str, str] = {}

    async def fake_internal(body, *, user_id=None):  # noqa: ANN001, ARG001
        captured["movement_type"] = body.movement_type
        captured["reference_type"] = body.reference_type or ""
        return SimpleNamespace(id=uuid.uuid4(), movement_type=body.movement_type)

    svc = StockService(session, tenant_id=uuid.uuid4())
    svc._post_movement_internal = fake_internal  # type: ignore[method-assign]
    svc._multi_warehouse_enabled = AsyncMock(return_value=True)  # type: ignore[method-assign]
    svc._validate_warehouse = AsyncMock()  # type: ignore[method-assign]

    out = await svc.post_purchase_return_122(
        material_id=uuid.uuid4(),
        quantity=Decimal("3"),
        unit_of_measure_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        reference_id=uuid.uuid4(),
        reference_type=PURCHASE_RETURN_LINE_REF,
        user_id=None,
    )

    assert captured["movement_type"] == "122"
    assert captured["reference_type"] == PURCHASE_RETURN_LINE_REF
    assert out.movement_type == "122"


@pytest.mark.asyncio
async def test_post_purchase_return_122_rejects_non_positive_quantity() -> None:
    from app.services.stock_service import StockService

    svc = StockService(MagicMock(), tenant_id=uuid.uuid4())
    with pytest.raises(ERPException) as exc:
        await svc.post_purchase_return_122(
            material_id=uuid.uuid4(),
            quantity=Decimal("0"),
            unit_of_measure_id=uuid.uuid4(),
            warehouse_id=uuid.uuid4(),
            reference_id=uuid.uuid4(),
            reference_type=PURCHASE_RETURN_LINE_REF,
            user_id=None,
        )
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_reverse_purchase_return_122_creates_123_movement() -> None:
    from app.services.stock_service import StockService

    svc = StockService(MagicMock(), tenant_id=uuid.uuid4())
    orig = SimpleNamespace(
        id=uuid.uuid4(),
        movement_type="122",
        material_id=uuid.uuid4(),
        quantity=Decimal("4"),
        unit_of_measure_id=uuid.uuid4(),
        warehouse_id=uuid.uuid4(),
        reference_type=PURCHASE_RETURN_LINE_REF,
        reference_id=uuid.uuid4(),
    )
    svc._mov_repo.get_by_id = AsyncMock(return_value=orig)  # type: ignore[method-assign]
    captured: dict[str, str] = {}

    async def fake_internal(body, *, user_id=None):  # noqa: ANN001, ARG001
        captured["movement_type"] = body.movement_type
        captured["reversed_movement_id"] = str(body.reversed_movement_id)
        return SimpleNamespace(id=uuid.uuid4(), movement_type=body.movement_type)

    svc._post_movement_internal = fake_internal  # type: ignore[method-assign]

    out = await svc.reverse_purchase_return_122(original_movement_122_id=orig.id, user_id=None)

    assert captured["movement_type"] == "123"
    assert captured["reversed_movement_id"] == str(orig.id)
    assert out.movement_type == "123"


@pytest.mark.asyncio
async def test_reverse_purchase_return_122_rejects_non_122_origin() -> None:
    from app.services.stock_service import StockService

    svc = StockService(MagicMock(), tenant_id=uuid.uuid4())
    orig = SimpleNamespace(id=uuid.uuid4(), movement_type="101")
    svc._mov_repo.get_by_id = AsyncMock(return_value=orig)  # type: ignore[method-assign]

    with pytest.raises(ERPException) as exc:
        await svc.reverse_purchase_return_122(original_movement_122_id=orig.id, user_id=None)

    assert exc.value.status_code == 400


def test_multi_source_cumulative_aggregate_uses_source_line_link_not_only_return_header_fk() -> None:
    """Tek SAFI altında birden fazla kaynak SAF: toplamlar iade başlığı FK'sına güvenmez."""
    from pathlib import Path

    root = Path(__file__).resolve().parent.parent / "app" / "repositories" / "purchase_receipt_repository.py"
    txt = root.read_text()
    i = txt.index("async def cumulative_returned_qty_by_source_line")
    j = txt.index("async def has_active_returns", i)
    block = txt[i:j]
    assert "source_purchase_receipt_id == source_header_id" not in block
    assert "ret_line.source_purchase_receipt_line_id.in_" in block


def test_multi_source_has_active_returns_uses_return_lines_not_only_return_header_fk() -> None:
    from pathlib import Path

    root = Path(__file__).resolve().parent.parent / "app" / "repositories" / "purchase_receipt_repository.py"
    txt = root.read_text()
    i = txt.index("async def has_active_returns")
    j = txt.index("class PurchaseReceiptLineRepository", i)
    block = txt[i:j]
    assert "source_purchase_receipt_id == source_header_id" not in block
    assert ".join(ret_line" in block


def test_duplicate_supplier_invoice_check_uses_list_returns_referencing_source_header() -> None:
    from pathlib import Path

    svc = Path(__file__).resolve().parent.parent / "app" / "services" / "purchase_receipt_service.py"
    text = svc.read_text()
    assert "list_returns_referencing_source_header" in text
