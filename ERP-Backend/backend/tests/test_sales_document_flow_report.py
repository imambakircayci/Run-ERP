"""Belge akış raporu akış durumu — DB gerektirmez."""

from decimal import Decimal

from app.services.sales_document_flow_report_service import _compute_flow_status


def test_flow_completed_when_no_open() -> None:
    st = _compute_flow_status(
        order_qty=Decimal("10"),
        delivered=Decimal("10"),
        invoiced=Decimal("10"),
        credited=Decimal("0"),
        open_del=Decimal("0"),
        open_inv=Decimal("0"),
        order_cancelled=False,
        header_has_overage=False,
    )
    assert st == "completed"


def test_flow_has_return_when_credited_positive() -> None:
    st = _compute_flow_status(
        order_qty=Decimal("10"),
        delivered=Decimal("10"),
        invoiced=Decimal("10"),
        credited=Decimal("1"),
        open_del=Decimal("0"),
        open_inv=Decimal("0"),
        order_cancelled=False,
        header_has_overage=False,
    )
    assert st == "has_return"


def test_flow_overage_takes_priority() -> None:
    st = _compute_flow_status(
        order_qty=Decimal("10"),
        delivered=Decimal("10"),
        invoiced=Decimal("10"),
        credited=Decimal("1"),
        open_del=Decimal("0"),
        open_inv=Decimal("0"),
        order_cancelled=False,
        header_has_overage=True,
    )
    assert st == "overage"


def test_flow_partial_when_open_and_progress() -> None:
    st = _compute_flow_status(
        order_qty=Decimal("10"),
        delivered=Decimal("3"),
        invoiced=Decimal("0"),
        credited=Decimal("0"),
        open_del=Decimal("7"),
        open_inv=Decimal("10"),
        order_cancelled=False,
        header_has_overage=False,
    )
    assert st == "partial"


def test_flow_open_when_no_progress() -> None:
    st = _compute_flow_status(
        order_qty=Decimal("10"),
        delivered=Decimal("0"),
        invoiced=Decimal("0"),
        credited=Decimal("0"),
        open_del=Decimal("10"),
        open_inv=Decimal("10"),
        order_cancelled=False,
        header_has_overage=False,
    )
    assert st == "open"


def test_flow_cancelled_order_is_open() -> None:
    st = _compute_flow_status(
        order_qty=Decimal("10"),
        delivered=Decimal("10"),
        invoiced=Decimal("10"),
        credited=Decimal("0"),
        open_del=Decimal("0"),
        open_inv=Decimal("0"),
        order_cancelled=True,
        header_has_overage=False,
    )
    assert st == "open"
