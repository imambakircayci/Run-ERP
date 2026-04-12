"""Lisans yenileme hesaplama ve aktif kapsam yansıtma testleri."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app.core.exceptions import ERPException
from app.schemas.permission_package import PackageBundleSelectionInput, PackageQuoteRequest
from app.services.license_pricing_service import LicensePricingService
from app.services.tenant_license_service import TenantLicenseService


def _selected_item(*, package_id: uuid.UUID, group: str, permission_key: str, package_name: str = "Paket") -> dict:
    return {
        "item_id": str(uuid.uuid4()),
        "package_id": str(package_id),
        "package_name": package_name,
        "permission_key": permission_key,
        "label": permission_key,
        "group": group,
        "kind": "action",
        "unit_price": 10,
        "is_default_selected": False,
        "line_total": 10,
    }


def test_build_quote_request_from_selected_items_groups_by_package_and_deduplicates() -> None:
    package_a = uuid.uuid4()
    package_b = uuid.uuid4()

    request = LicensePricingService._build_quote_request_from_selected_items(
        [
            _selected_item(package_id=package_b, group="Cari", permission_key="cari.view", package_name="B"),
            _selected_item(package_id=package_a, group="Stok", permission_key="stock.view", package_name="A"),
            _selected_item(package_id=package_a, group="Stok", permission_key="stock.create", package_name="A"),
            _selected_item(package_id=package_a, group="Dashboard", permission_key="dashboard.view", package_name="A"),
        ],
    )

    assert [selection.package_id for selection in request.selections] == sorted([package_a, package_b], key=str)
    by_package = {selection.package_id: selection.selected_groups for selection in request.selections}
    assert by_package[package_a] == ["Stok", "Dashboard"]
    assert by_package[package_b] == ["Cari"]


def test_preview_current_scope_quote_returns_clear_error_when_catalog_no_longer_matches(monkeypatch: pytest.MonkeyPatch) -> None:
    service = LicensePricingService(session=None)  # type: ignore[arg-type]

    async def fake_preview(_request):
        raise ERPException(status_code=400, detail="Paket dışı modül seçimi tespit edildi.")

    monkeypatch.setattr(service, "preview_registration_quote", fake_preview)

    with pytest.raises(ERPException) as exc_info:
        asyncio.run(
            service.preview_current_scope_quote(
                [_selected_item(package_id=uuid.uuid4(), group="Cari", permission_key="cari.view")],
            ),
        )

    assert exc_info.value.status_code == 400
    assert "Lisans değiştir" in str(exc_info.value.detail)


def test_get_current_state_prefers_active_license_scope_and_amount(monkeypatch: pytest.MonkeyPatch) -> None:
    service = TenantLicenseService(session=None)  # type: ignore[arg-type]
    now = datetime.now(UTC)
    active_package_id = uuid.uuid4()
    registration_package_id = uuid.uuid4()

    active_license = SimpleNamespace(
        id=uuid.uuid4(),
        currency="TRY",
        payment_method="card",
        seat_count=9,
        starts_at=now - timedelta(days=30),
        ends_at=now + timedelta(days=335),
        subtotal_amount=999.0,
        total_amount=999.0,
        selected_packages=[
            {
                "package_id": str(active_package_id),
                "package_name": "Yeni Paket",
                "duration_months": 12,
                "base_price": 0,
                "selected_groups": ["Cari"],
            },
        ],
        selected_items=[
            _selected_item(package_id=active_package_id, group="Cari", permission_key="cari.view", package_name="Yeni Paket"),
        ],
    )
    registration = SimpleNamespace(requested_user_count=2)
    selection = SimpleNamespace(
        currency="TRY",
        duration_months=12,
        subtotal_amount=20.0,
        total_amount=20.0,
        seat_count=2,
        selected_packages=[
            {
                "package_id": str(registration_package_id),
                "package_name": "Eski Başvuru",
                "duration_months": 12,
                "base_price": 0,
                "selected_groups": ["Stok"],
            },
        ],
        selected_items=[
            _selected_item(
                package_id=registration_package_id,
                group="Stok",
                permission_key="stock.view",
                package_name="Eski Başvuru",
            ),
        ],
    )

    async def fake_get_active_license(_tenant_id):
        return active_license

    async def fake_get_registration_for_tenant(_tenant_id):
        return registration

    async def fake_get_registration_selection_for_tenant(_tenant_id):
        return selection

    async def fake_count_users(_schema_name):
        return 4

    async def fake_list_requests(_tenant_id):
        return []

    monkeypatch.setattr(service, "get_active_license", fake_get_active_license)
    monkeypatch.setattr(service, "_get_registration_for_tenant", fake_get_registration_for_tenant)
    monkeypatch.setattr(service, "_get_registration_selection_for_tenant", fake_get_registration_selection_for_tenant)
    monkeypatch.setattr(service, "_count_tenant_users", fake_count_users)
    monkeypatch.setattr(service, "list_activation_requests_for_tenant", fake_list_requests)

    state = asyncio.run(
        service.get_current_state(
            tenant_id=uuid.uuid4(),
            schema_name="tenant_demo",
            user_id=uuid.uuid4(),
        ),
    )

    assert state.requested_user_count == 9
    assert state.estimated_total_amount == 999.0
    assert state.available_items[0].group == "Cari"
    assert state.company_license is not None
    assert state.company_license.selected_items[0].group == "Cari"


def test_filter_addon_quote_request_skips_group_if_owned_from_any_package() -> None:
    pkg_a = uuid.uuid4()
    pkg_b = uuid.uuid4()
    owned = TenantLicenseService._owned_addon_group_names(
        [_selected_item(package_id=pkg_a, group="Stok", permission_key="stock.view")],
    )
    body = PackageQuoteRequest(
        selections=[
            PackageBundleSelectionInput(package_id=pkg_b, selected_groups=["Stok", "Yeni Modül"]),
        ],
    )
    filtered = TenantLicenseService._filter_addon_quote_request(owned, body)
    assert len(filtered.selections) == 1
    assert filtered.selections[0].package_id == pkg_b
    assert filtered.selections[0].selected_groups == ["Yeni Modül"]
