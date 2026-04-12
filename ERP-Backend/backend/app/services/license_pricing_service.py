import uuid
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.permission_package import PermissionPackage, PermissionPackageItem
from app.schemas.permission_package import (
    PackageBundleSelectionInput,
    PackageQuoteLineResponse,
    PackageQuotePackageResponse,
    PackageQuoteRequest,
    PackageQuoteResponse,
    label_for_permission,
)
from app.services.permission_package_service import PermissionPackageService


@dataclass(frozen=True)
class CalculatedLine:
    item_id: uuid.UUID
    package_id: uuid.UUID
    package_name: str
    permission_key: str
    label: str
    group: str
    kind: str
    unit_price: float
    is_default_selected: bool
    line_total: float


class LicensePricingService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._packages = PermissionPackageService(session)

    async def preview_registration_quote(self, request: PackageQuoteRequest) -> PackageQuoteResponse:
        if not request.selections:
            raise ERPException(status_code=400, detail="En az bir paket seçilmelidir.")

        package_rows: list[PackageQuotePackageResponse] = []
        item_rows: list[PackageQuoteLineResponse] = []
        currency: str | None = None
        duration_months = 12
        subtotal = 0.0

        for selection in request.selections:
            package = await self._require_package(selection.package_id, active_only=True)
            items = await self._packages.list_package_items(package.id)
            selected_lines = self._build_registration_lines(package, items, selection)
            package_rows.append(
                PackageQuotePackageResponse(
                    package_id=package.id,
                    package_name=package.name,
                    duration_months=package.duration_months,
                    base_price=0,
                    selected_groups=list(selection.selected_groups),
                ),
            )
            item_rows.extend([self._line_to_schema(line) for line in selected_lines])
            currency = currency or package.currency
            duration_months = max(duration_months, int(package.duration_months or 12))
            subtotal += sum(line.line_total for line in selected_lines)

        return PackageQuoteResponse(
            currency=currency or "TRY",
            duration_months=duration_months,
            subtotal_amount=round(subtotal, 2),
            total_amount=round(subtotal, 2),
            selected_packages=package_rows,
            selected_items=item_rows,
        )

    async def preview_current_scope_quote(self, selected_items: list[dict] | None) -> PackageQuoteResponse:
        request = self._build_quote_request_from_selected_items(selected_items)
        if not request.selections:
            raise ERPException(status_code=400, detail="Aktif lisans kapsamı içinde fiyatlandırılacak modül bulunamadı.")
        try:
            return await self.preview_registration_quote(request)
        except ERPException as exc:
            if exc.status_code == 400:
                raise ERPException(
                    status_code=400,
                    detail=(
                        "Mevcut lisans kapsamı güncel paket kataloğu ile eşleştirilemedi. "
                        "Lütfen 'Lisans değiştir' seçeneği ile yeni kapsam belirleyin."
                    ),
                ) from exc
            raise

    async def _require_package(self, package_id: uuid.UUID, *, active_only: bool) -> PermissionPackage:
        package = await self._session.get(PermissionPackage, package_id)
        if not package:
            raise ERPException(status_code=404, detail="Paket bulunamadı.")
        if active_only and not package.is_active:
            raise ERPException(status_code=400, detail="Seçilen paket aktif değil.")
        return package

    def _build_registration_lines(
        self,
        package: PermissionPackage,
        items: list[PermissionPackageItem],
        selection: PackageBundleSelectionInput,
    ) -> list[CalculatedLine]:
        selected_groups = {group.strip() for group in selection.selected_groups if group.strip()}
        available_groups = {label_for_permission(item.permission_key)[1] for item in items}
        unknown_groups = selected_groups - available_groups
        if unknown_groups:
            raise ERPException(status_code=400, detail="Paket dışı modül seçimi tespit edildi.")

        lines: list[CalculatedLine] = []
        for item in items:
            _, group, _ = label_for_permission(item.permission_key)
            include_item = group in selected_groups
            if not include_item:
                continue
            label, group, kind = label_for_permission(item.permission_key)
            unit_price = float(item.unit_price or 0)
            lines.append(
                CalculatedLine(
                    item_id=item.id,
                    package_id=package.id,
                    package_name=package.name,
                    permission_key=item.permission_key,
                    label=label,
                    group=group,
                    kind=kind,
                    unit_price=unit_price,
                    is_default_selected=item.is_default_selected,
                    line_total=round(unit_price, 2),
                ),
            )
        return lines

    @staticmethod
    def _line_to_schema(line: CalculatedLine) -> PackageQuoteLineResponse:
        return PackageQuoteLineResponse(
            item_id=line.item_id,
            package_id=line.package_id,
            package_name=line.package_name,
            permission_key=line.permission_key,
            label=line.label,
            group=line.group,
            kind=line.kind,
            unit_price=line.unit_price,
            is_default_selected=line.is_default_selected,
            line_total=line.line_total,
        )

    @staticmethod
    def _build_quote_request_from_selected_items(selected_items: list[dict] | None) -> PackageQuoteRequest:
        grouped: dict[uuid.UUID, list[str]] = {}
        seen_by_package: dict[uuid.UUID, set[str]] = {}

        for raw in list(selected_items or []):
            package_id_raw = raw.get("package_id")
            group = str(raw.get("group") or "").strip()
            if not package_id_raw or not group:
                continue

            package_id = package_id_raw if isinstance(package_id_raw, uuid.UUID) else uuid.UUID(str(package_id_raw))
            normalized_group = group.casefold()
            grouped.setdefault(package_id, [])
            seen_by_package.setdefault(package_id, set())

            if normalized_group in seen_by_package[package_id]:
                continue

            seen_by_package[package_id].add(normalized_group)
            grouped[package_id].append(group)

        return PackageQuoteRequest(
            selections=[
                PackageBundleSelectionInput(package_id=package_id, selected_groups=grouped[package_id])
                for package_id in sorted(grouped.keys(), key=str)
            ],
        )

