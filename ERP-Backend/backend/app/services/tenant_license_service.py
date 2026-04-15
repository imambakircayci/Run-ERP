import calendar
import uuid
from datetime import UTC, datetime

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.exceptions import ERPException, ForbiddenError
from app.core.permissions import (
    DASHBOARD_VIEW,
    USERS_CREATE,
    USERS_STATUS,
    USERS_UPDATE,
    USERS_VIEW,
    normalize_permissions,
)
from app.models.license_activation_request import LicenseActivationRequest
from app.models.registration import RegistrationRequest
from app.models.registration_package_selection import RegistrationPackageSelection
from app.models.tenant import Tenant
from app.models.tenant_license import TenantLicense
from app.schemas.license import (
    CompanyLicenseActivationGroup,
    CompanyLicenseSummary,
    LicenseActivationRequestCreate,
    LicenseActivationRequestResponse,
    LicenseActivationRequestReview,
    LicenseCurrentStateResponse,
    LicenseRenewalMode,
    LicenseRenewalPreviewRequest,
    LicenseRenewalPreviewResponse,
    LicenseRenewalStartRequest,
    RegistrationQuoteSummary,
    SeatChangeDecreaseRequest,
    SeatChangePreviewRequest,
    SeatChangePreviewResponse,
    SeatChangeStartRequest,
)
from app.schemas.permission_package import (
    PackageBundleSelectionInput,
    PackageQuoteLineResponse,
    PackageQuotePackageResponse,
    PackageQuoteRequest,
    PackageQuoteResponse,
)
from app.services.license_pricing_service import LicensePricingService

PRIMARY_ADMIN_BASE_PERMISSIONS = normalize_permissions(
    [
        DASHBOARD_VIEW,
        USERS_VIEW,
        USERS_CREATE,
        USERS_UPDATE,
        USERS_STATUS,
    ],
)

RENEWAL_EXTEND_MONTHS = 12
LICENSE_REQUEST_KIND_RENEWAL = "renewal"
LICENSE_REQUEST_KIND_SEAT_CHANGE = "seat_change"


class TenantLicenseService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def save_registration_selection(
        self,
        *,
        registration_id: uuid.UUID,
        quote_request: PackageQuoteRequest,
    ) -> None:
        quote = await LicensePricingService(self._session).preview_registration_quote(quote_request)
        registration = await self._session.get(RegistrationRequest, registration_id)
        seat_count = int(registration.requested_user_count) if registration else 1
        package_name_snapshot = self._package_name_from_packages(quote.selected_packages)
        existing = await self._session.execute(
            select(RegistrationPackageSelection).where(
                RegistrationPackageSelection.registration_id == registration_id,
            ),
        )
        row = existing.scalar_one_or_none()
        payload = {
            "package_name_snapshot": package_name_snapshot,
            "seat_count": seat_count,
            "currency": quote.currency,
            "duration_months": quote.duration_months,
            "subtotal_amount": quote.subtotal_amount,
            "total_amount": quote.total_amount,
            "selected_packages": [item.model_dump(mode="json") for item in quote.selected_packages],
            "pricing_snapshot": quote.model_dump(mode="json"),
            "selected_items": [item.model_dump(mode="json") for item in quote.selected_items],
        }
        if row:
            for key, value in payload.items():
                setattr(row, key, value)
        else:
            self._session.add(RegistrationPackageSelection(registration_id=registration_id, **payload))
        await self._session.flush()

    async def get_registration_quote(self, registration_id: uuid.UUID) -> PackageQuoteResponse | None:
        row = await self._get_registration_selection(registration_id)
        if not row:
            return None
        return PackageQuoteResponse(
            currency=row.currency,
            duration_months=row.duration_months,
            subtotal_amount=float(row.subtotal_amount or 0),
            total_amount=float(row.total_amount or 0),
            selected_packages=self._selected_packages_from_row(row.selected_packages),
            selected_items=self._selected_items_from_row(row.selected_items),
        )

    async def get_active_license(self, tenant_id: uuid.UUID) -> TenantLicense | None:
        result = await self._session.execute(
            select(TenantLicense)
            .where(
                TenantLicense.tenant_id == tenant_id,
                TenantLicense.status == "active",
            )
            .order_by(TenantLicense.starts_at.desc()),
        )
        return result.scalars().first()

    async def has_active_company_license(self, tenant_id: uuid.UUID) -> bool:
        return await self.get_active_license(tenant_id) is not None

    async def list_activation_requests_for_tenant(
        self,
        tenant_id: uuid.UUID,
    ) -> list[LicenseActivationRequestResponse]:
        result = await self._session.execute(
            select(LicenseActivationRequest)
            .where(LicenseActivationRequest.tenant_id == tenant_id)
            .order_by(LicenseActivationRequest.created_at.desc()),
        )
        return [self._build_activation_request_response(row) for row in result.scalars().all()]

    async def get_entitled_permissions_for_user(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        user_id: uuid.UUID,
    ) -> set[str]:
        user_info = await self._get_user_snapshot(schema_name=schema_name, user_id=user_id)
        if not user_info or not user_info["is_active"]:
            return set()

        company_license = await self.get_active_license(tenant_id)
        if user_info["is_primary_admin"]:
            if not company_license:
                return set(PRIMARY_ADMIN_BASE_PERMISSIONS)
            company_permissions = self._permission_keys_from_items(company_license.selected_items)
            return set(normalize_permissions([*PRIMARY_ADMIN_BASE_PERMISSIONS, *company_permissions]))

        if not company_license:
            return set()

        company_permissions = self._permission_keys_from_items(company_license.selected_items)
        # Lisandaki ham anahtarlar + catalog `requires` zinciri — şirket yöneticisi dalındaki
        # normalize_permissions ile aynı mantık. Aksi halde pakette yalnızca örn.
        # PROCUREMENT_RECEIPT_VIEW varken STOCK_VIEW/MATERIAL_VIEW listede yok diye
        # kullanıcıya Stok menüsü ve bağımlı sekmeler hiç görünmez.
        company_allowed = set(normalize_permissions(company_permissions))
        assigned_permissions = normalize_permissions(list(user_info["permissions"] or []))
        return {
            permission for permission in assigned_permissions if permission in company_allowed
        }

    async def get_current_state(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        user_id: uuid.UUID,
    ) -> LicenseCurrentStateResponse:
        _ = user_id
        company_license = await self.get_active_license(tenant_id)
        registration = await self._get_registration_for_tenant(tenant_id)
        selection = await self._get_registration_selection_for_tenant(tenant_id)
        requested_user_count = int(
            company_license.seat_count
            if company_license
            else registration.requested_user_count
            if registration
            else selection.seat_count if selection else 0
        )
        used_seat_count = await self._count_tenant_users(schema_name)
        seat_limit = int(company_license.seat_count if company_license else requested_user_count)
        remaining_seat_count = max(seat_limit - used_seat_count, 0)

        return LicenseCurrentStateResponse(
            company_license=self._build_company_license_summary(
                company_license,
                used_seat_count=used_seat_count,
            ),
            registration_quote=self._build_registration_quote_summary(selection),
            requested_user_count=requested_user_count,
            used_seat_count=used_seat_count,
            remaining_seat_count=remaining_seat_count,
            estimated_total_amount=(
                float(company_license.total_amount or 0)
                if company_license
                else round(float(selection.total_amount or 0) * requested_user_count, 2) if selection else 0
            ),
            payment_requests=await self.list_activation_requests_for_tenant(tenant_id),
            available_items=(
                self._selected_items_from_row(company_license.selected_items)
                if company_license
                else self._selected_items_from_row(selection.selected_items) if selection else []
            ),
        )

    async def start_license(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        user_id: uuid.UUID,
        body: LicenseActivationRequestCreate,
    ) -> LicenseActivationRequestResponse:
        user_info = await self._get_user_snapshot(schema_name=schema_name, user_id=user_id)
        if not user_info or not user_info["is_primary_admin"]:
            raise ForbiddenError("Lisansı yalnızca şirket yöneticisi başlatabilir.")
        if not user_info["is_active"]:
            raise ForbiddenError("Pasif kullanıcı ile lisans başlatılamaz.")
        if await self.get_active_license(tenant_id):
            raise ERPException(status_code=400, detail="Şirket lisansı zaten aktif.")
        if await self._get_pending_activation_request(tenant_id):
            raise ERPException(status_code=400, detail="Bekleyen bir ödeme onayı zaten var.")

        registration = await self._get_registration_for_tenant(tenant_id)
        selection = await self._get_registration_selection_for_tenant(tenant_id)
        if not registration or not selection:
            raise ERPException(status_code=400, detail="Başvuru paketi bulunamadı.")

        seat_count = max(int(registration.requested_user_count or 0), 1)
        starts_at = datetime.now(UTC)
        ends_at = self._add_months(starts_at, max(int(selection.duration_months or 0), 1))
        total_amount = round(float(selection.total_amount or 0) * seat_count, 2)
        request_row = LicenseActivationRequest(
            tenant_id=tenant_id,
            registration_id=registration.id,
            package_name_snapshot=selection.package_name_snapshot,
            seat_count=seat_count,
            payment_method=body.payment_method,
            status="pending",
            currency=selection.currency,
            total_amount=total_amount,
            starts_at=starts_at,
            ends_at=ends_at,
            selected_packages=list(selection.selected_packages or []),
            selected_items=list(selection.selected_items or []),
        )
        self._session.add(request_row)
        await self._session.flush()

        if body.payment_method == "card":
            license_row = await self._activate_company_license(request_row)
            request_row.status = "approved"
            request_row.reviewed_at = datetime.now(UTC)
            request_row.admin_notes = "Kart ödemesi simülasyon ile otomatik onaylandı."
            request_row.tenant_license_id = license_row.id

        await self._session.flush()
        await self._session.refresh(request_row)
        return self._build_activation_request_response(request_row)

    async def list_all_activation_requests_grouped(self) -> list[CompanyLicenseActivationGroup]:
        tenants = await self._session.execute(select(Tenant).order_by(Tenant.name.asc()))
        groups: list[CompanyLicenseActivationGroup] = []
        for tenant in tenants.scalars().all():
            registration = await self._get_registration_for_tenant(tenant.id)
            selection = await self._get_registration_selection_for_tenant(tenant.id)
            requests = await self.list_activation_requests_for_tenant(tenant.id)
            company_license = await self.get_active_license(tenant.id)
            if not requests and not registration and not company_license:
                continue
            groups.append(
                CompanyLicenseActivationGroup(
                    tenant_id=tenant.id,
                    tenant_name=tenant.name,
                    requested_user_count=int(registration.requested_user_count) if registration else 0,
                    registration_total_amount=round(
                        float(selection.total_amount or 0) * int(registration.requested_user_count or 0),
                        2,
                    ) if selection and registration else 0,
                    company_license_start_at=company_license.starts_at if company_license else None,
                    company_license_end_at=company_license.ends_at if company_license else None,
                    selected_packages=self._selected_packages_from_row(
                        company_license.selected_packages if company_license else selection.selected_packages if selection else [],
                    ),
                    requests=requests,
                ),
            )
        return groups

    @staticmethod
    def _per_seat_total_from_items(items: list[dict] | None) -> float:
        total = 0.0
        for it in list(items or []):
            total += float(it.get("line_total") or 0)
        return round(total, 2)

    def _renewal_period_bounds(self, license_row: TenantLicense) -> tuple[datetime, datetime]:
        now = datetime.now(UTC)
        end = license_row.ends_at
        if end.tzinfo is None:
            end = end.replace(tzinfo=UTC)
        if end >= now:
            starts_at = end
            ends_at = self._add_months(end, RENEWAL_EXTEND_MONTHS)
        else:
            starts_at = now
            ends_at = self._add_months(now, RENEWAL_EXTEND_MONTHS)
        return starts_at, ends_at

    @staticmethod
    def _owned_addon_group_names(selected_items: list[dict] | None) -> set[str]:
        """Lisansta hangi paketten gelirse gelsin, sahip olunan modül grup adları (casefold)."""
        owned: set[str] = set()
        for raw in list(selected_items or []):
            g = str(raw.get("group") or "").strip().casefold()
            if g:
                owned.add(g)
        return owned

    @staticmethod
    def _filter_addon_quote_request(
        owned_group_names: set[str],
        body_selections: PackageQuoteRequest,
    ) -> PackageQuoteRequest:
        new_selections: list[PackageBundleSelectionInput] = []
        for sel in body_selections.selections:
            pkg_id = sel.package_id
            new_groups: list[str] = []
            for raw_g in sel.selected_groups:
                g = raw_g.strip()
                if not g:
                    continue
                if g.casefold() in owned_group_names:
                    continue
                new_groups.append(g)
            if new_groups:
                new_selections.append(PackageBundleSelectionInput(package_id=pkg_id, selected_groups=new_groups))
        return PackageQuoteRequest(selections=new_selections)

    @staticmethod
    def _remaining_period_ratio_for_license(lic: TenantLicense) -> float:
        now = datetime.now(UTC)
        starts = lic.starts_at
        ends = lic.ends_at
        if starts.tzinfo is None:
            starts = starts.replace(tzinfo=UTC)
        if ends.tzinfo is None:
            ends = ends.replace(tzinfo=UTC)
        period_sec = max((ends - starts).total_seconds(), 0.0)
        remaining_sec = max((ends - now).total_seconds(), 0.0)
        ratio = remaining_sec / period_sec if period_sec > 0 else 0.0
        return min(max(ratio, 0.0), 1.0)

    @staticmethod
    def _merge_selected_package_rows(existing: list, new_rows: list) -> list:
        by_id: dict[str, dict] = {}
        for row in list(existing or []):
            if not isinstance(row, dict):
                continue
            pid = str(row.get("package_id") or "")
            if not pid:
                continue
            by_id[pid] = dict(row)
        for row in list(new_rows or []):
            if not isinstance(row, dict):
                continue
            pid = str(row.get("package_id") or "")
            if not pid:
                continue
            new_name = row.get("package_name")
            new_dur = row.get("duration_months")
            if pid not in by_id:
                by_id[pid] = dict(row)
                continue
            cur = by_id[pid]
            cur_groups = list(cur.get("selected_groups") or [])
            seen = {str(x).casefold() for x in cur_groups}
            for g in row.get("selected_groups") or []:
                if str(g).casefold() not in seen:
                    cur_groups.append(g)
                    seen.add(str(g).casefold())
            cur["selected_groups"] = cur_groups
            if new_name:
                cur["package_name"] = new_name
            if new_dur is not None:
                cur["duration_months"] = new_dur
        return list(by_id.values())

    async def _compute_renewal_quote(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        body: LicenseRenewalPreviewRequest,
    ) -> LicenseRenewalPreviewResponse:
        lic = await self.get_active_license(tenant_id)
        if not lic:
            raise ERPException(status_code=400, detail="Aktif lisans bulunamadı.")
        used = await self._count_tenant_users(schema_name)
        if body.seat_count < used:
            raise ERPException(
                status_code=400,
                detail=(
                    f"Seçilen kullanıcı sayısı ({body.seat_count}), mevcut kullanıcı sayısından ({used}) "
                    "az olamaz. Kullanıcılar sekmesinden kullanıcı silin veya sayıyı yükseltin."
                ),
            )
        if body.mode == LicenseRenewalMode.ADDON_CATALOG:
            assert body.selections is not None
            owned = self._owned_addon_group_names(
                list(lic.selected_items) if lic.selected_items else None,
            )
            filtered = self._filter_addon_quote_request(owned, body.selections)
            if not filtered.selections:
                raise ERPException(
                    status_code=400,
                    detail="Seçilen modüller zaten lisansınızda veya eklenecek yeni modül yok.",
                )
            quote = await LicensePricingService(self._session).preview_registration_quote(filtered)
            ratio = self._remaining_period_ratio_for_license(lic)
            if ratio <= 0:
                raise ERPException(
                    status_code=400,
                    detail="Lisans süresi dolmuş veya geçerli dönem kalmadı; kalan süre için modül eklenemez.",
                )
            per_seat_full = round(float(quote.total_amount or 0), 2)
            per_seat = round(per_seat_full * ratio, 2)
            total_amount = round(per_seat * body.seat_count, 2)
            package_name_snapshot = self._package_name_from_packages(quote.selected_packages)
            return LicenseRenewalPreviewResponse(
                currency=quote.currency,
                per_seat_amount=per_seat,
                total_amount=total_amount,
                seat_count=body.seat_count,
                used_user_count=used,
                extend_months=0,
                new_starts_at=lic.starts_at,
                new_ends_at=lic.ends_at,
                package_name_snapshot=package_name_snapshot,
                selected_packages=quote.selected_packages,
                selected_items=quote.selected_items,
                remaining_period_ratio=ratio,
            )

        if body.mode == LicenseRenewalMode.REGISTRATION_CATALOG:
            assert body.selections is not None
            quote = await LicensePricingService(self._session).preview_registration_quote(body.selections)
            per_seat = round(float(quote.total_amount or 0), 2)
            package_name_snapshot = self._package_name_from_packages(quote.selected_packages)
            selected_packages = quote.selected_packages
            selected_items = quote.selected_items
            currency = quote.currency
        else:
            quote = await LicensePricingService(self._session).preview_current_scope_quote(lic.selected_items)
            per_seat = round(float(quote.total_amount or 0), 2)
            package_name_snapshot = self._package_name_from_packages(quote.selected_packages)
            selected_packages = quote.selected_packages
            selected_items = quote.selected_items
            currency = quote.currency

        total_amount = round(per_seat * body.seat_count, 2)
        starts_at, ends_at = self._renewal_period_bounds(lic)
        return LicenseRenewalPreviewResponse(
            currency=currency,
            per_seat_amount=per_seat,
            total_amount=total_amount,
            seat_count=body.seat_count,
            used_user_count=used,
            extend_months=RENEWAL_EXTEND_MONTHS,
            new_starts_at=starts_at,
            new_ends_at=ends_at,
            package_name_snapshot=package_name_snapshot,
            selected_packages=selected_packages,
            selected_items=selected_items,
            remaining_period_ratio=None,
        )

    async def preview_license_renewal(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        body: LicenseRenewalPreviewRequest,
    ) -> LicenseRenewalPreviewResponse:
        return await self._compute_renewal_quote(tenant_id=tenant_id, schema_name=schema_name, body=body)

    async def start_license_renewal(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        user_id: uuid.UUID,
        body: LicenseRenewalStartRequest,
    ) -> LicenseActivationRequestResponse:
        user_info = await self._get_user_snapshot(schema_name=schema_name, user_id=user_id)
        if not user_info or not user_info["is_primary_admin"]:
            raise ForbiddenError("Lisans uzatmayı yalnızca şirket yöneticisi başlatabilir.")
        if not user_info["is_active"]:
            raise ForbiddenError("Pasif kullanıcı ile işlem yapılamaz.")
        lic = await self.get_active_license(tenant_id)
        if not lic:
            raise ERPException(status_code=400, detail="Aktif lisans bulunamadı.")
        if await self._get_pending_activation_request(tenant_id):
            raise ERPException(status_code=400, detail="Bekleyen bir ödeme onayı zaten var.")

        preview_body = LicenseRenewalPreviewRequest(
            mode=body.mode,
            seat_count=body.seat_count,
            selections=body.selections,
        )
        preview = await self._compute_renewal_quote(
            tenant_id=tenant_id,
            schema_name=schema_name,
            body=preview_body,
        )
        registration = await self._get_registration_for_tenant(tenant_id)

        request_row = LicenseActivationRequest(
            tenant_id=tenant_id,
            registration_id=registration.id if registration else None,
            renewal_base_license_id=lic.id,
            request_kind=LICENSE_REQUEST_KIND_RENEWAL,
            renewal_quote_mode=body.mode,
            package_name_snapshot=preview.package_name_snapshot,
            seat_count=body.seat_count,
            payment_method=body.payment_method,
            status="pending",
            currency=preview.currency,
            total_amount=preview.total_amount,
            starts_at=preview.new_starts_at,
            ends_at=preview.new_ends_at,
            selected_packages=[p.model_dump(mode="json") for p in preview.selected_packages],
            selected_items=[i.model_dump(mode="json") for i in preview.selected_items],
        )
        self._session.add(request_row)
        await self._session.flush()

        if body.payment_method == "card":
            if body.mode == LicenseRenewalMode.ADDON_CATALOG:
                await self._apply_addon_to_license(request_row, lic)
            else:
                await self._apply_renewal_to_license(request_row, lic)
            request_row.status = "approved"
            request_row.reviewed_at = datetime.now(UTC)
            request_row.admin_notes = (
                "Kart ödemesi (lisans modül ekleme) simülasyonu ile onaylandı."
                if body.mode == LicenseRenewalMode.ADDON_CATALOG
                else "Kart ödemesi (lisans yenileme) simülasyonu ile onaylandı."
            )
            request_row.tenant_license_id = lic.id

        await self._session.flush()
        await self._session.refresh(request_row)
        return self._build_activation_request_response(request_row)

    async def preview_seat_change(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        body: SeatChangePreviewRequest,
    ) -> SeatChangePreviewResponse:
        lic = await self.get_active_license(tenant_id)
        if not lic:
            raise ERPException(status_code=400, detail="Aktif lisans bulunamadı.")
        current = max(int(lic.seat_count or 0), 1)
        target = int(body.target_seat_count)
        used = await self._count_tenant_users(schema_name)
        now = datetime.now(UTC)
        starts = lic.starts_at
        ends = lic.ends_at
        if starts.tzinfo is None:
            starts = starts.replace(tzinfo=UTC)
        if ends.tzinfo is None:
            ends = ends.replace(tzinfo=UTC)
        period_sec = max((ends - starts).total_seconds(), 0.0)
        remaining_sec = max((ends - now).total_seconds(), 0.0)
        ratio = remaining_sec / period_sec if period_sec > 0 else 0.0
        ratio = min(max(ratio, 0.0), 1.0)

        if target == current:
            raise ERPException(status_code=400, detail="Hedef kullanıcı miktarı mevcut ile aynı.")
        if target < current:
            if used > target:
                raise ForbiddenError(
                    f"Şirkette {used} kullanıcı kaydı var; kullanıcı miktarı {target} altına indirilemez. "
                    "Önce kullanıcıları pasifleştirin veya silin.",
                )
            return SeatChangePreviewResponse(
                kind="decrease",
                current_seat_count=current,
                target_seat_count=target,
                delta_seats=target - current,
                used_user_count=used,
                currency=str(lic.currency or "TRY"),
                additional_amount=0.0,
                remaining_period_ratio=ratio,
            )

        delta = target - current
        per_seat_contract = float(lic.total_amount or 0) / float(current)
        additional = round(per_seat_contract * ratio * float(delta), 2)
        return SeatChangePreviewResponse(
            kind="increase",
            current_seat_count=current,
            target_seat_count=target,
            delta_seats=delta,
            used_user_count=used,
            currency=str(lic.currency or "TRY"),
            additional_amount=additional,
            remaining_period_ratio=ratio,
        )

    async def apply_seat_decrease(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        user_id: uuid.UUID,
        body: SeatChangeDecreaseRequest,
    ) -> CompanyLicenseSummary:
        user_info = await self._get_user_snapshot(schema_name=schema_name, user_id=user_id)
        if not user_info or not user_info["is_primary_admin"]:
            raise ForbiddenError("Bu işlemi yalnızca şirket yöneticisi yapabilir.")
        if not user_info["is_active"]:
            raise ForbiddenError("Pasif kullanıcı ile işlem yapılamaz.")
        lic = await self.get_active_license(tenant_id)
        if not lic:
            raise ERPException(status_code=400, detail="Aktif lisans bulunamadı.")
        if await self._get_pending_activation_request(tenant_id):
            raise ERPException(status_code=400, detail="Bekleyen bir ödeme onayı varken kullanıcı miktarı azaltılamaz.")

        preview = await self.preview_seat_change(
            tenant_id=tenant_id,
            schema_name=schema_name,
            body=SeatChangePreviewRequest(target_seat_count=body.target_seat_count),
        )
        if preview.kind != "decrease":
            raise ERPException(
                status_code=400,
                detail="Kullanıcı miktarı artışı için ödeme akışını kullanın; azaltma yalnızca hedef mevcuttan küçükse geçerlidir.",
            )

        lic.seat_count = preview.target_seat_count
        tenant = await self._session.get(Tenant, tenant_id)
        if tenant:
            tenant.seat_limit = preview.target_seat_count
        await self._session.flush()
        await self._session.refresh(lic)
        used = await self._count_tenant_users(schema_name)
        summary = self._build_company_license_summary(lic, used_seat_count=used)
        if summary is None:
            raise ERPException(status_code=500, detail="Lisans özeti oluşturulamadı.")
        return summary

    async def start_seat_change(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        user_id: uuid.UUID,
        body: SeatChangeStartRequest,
    ) -> LicenseActivationRequestResponse:
        user_info = await self._get_user_snapshot(schema_name=schema_name, user_id=user_id)
        if not user_info or not user_info["is_primary_admin"]:
            raise ForbiddenError("Bu işlemi yalnızca şirket yöneticisi başlatabilir.")
        if not user_info["is_active"]:
            raise ForbiddenError("Pasif kullanıcı ile işlem yapılamaz.")
        lic = await self.get_active_license(tenant_id)
        if not lic:
            raise ERPException(status_code=400, detail="Aktif lisans bulunamadı.")
        if await self._get_pending_activation_request(tenant_id):
            raise ERPException(status_code=400, detail="Bekleyen bir ödeme onayı zaten var.")

        preview = await self.preview_seat_change(
            tenant_id=tenant_id,
            schema_name=schema_name,
            body=SeatChangePreviewRequest(target_seat_count=body.target_seat_count),
        )
        if preview.kind != "increase":
            raise ERPException(
                status_code=400,
                detail="Kullanıcı miktarı azaltma için ücret alınmaz; \"Kullanıcı miktarını azalt\" ile anında uygulayın.",
            )

        registration = await self._get_registration_for_tenant(tenant_id)
        request_row = LicenseActivationRequest(
            tenant_id=tenant_id,
            registration_id=registration.id if registration else None,
            renewal_base_license_id=lic.id,
            request_kind=LICENSE_REQUEST_KIND_SEAT_CHANGE,
            renewal_quote_mode=None,
            package_name_snapshot=lic.package_name_snapshot,
            seat_count=preview.target_seat_count,
            payment_method=body.payment_method,
            status="pending",
            currency=preview.currency,
            total_amount=preview.additional_amount,
            starts_at=lic.starts_at,
            ends_at=lic.ends_at,
            selected_packages=list(lic.selected_packages or []),
            selected_items=list(lic.selected_items or []),
        )
        self._session.add(request_row)
        await self._session.flush()

        if body.payment_method == "card":
            await self._apply_seat_change_payment_to_license(request_row, lic)
            request_row.status = "approved"
            request_row.reviewed_at = datetime.now(UTC)
            request_row.admin_notes = "Kart ödemesi (kullanıcı miktarı artışı) simülasyonu ile onaylandı."
            request_row.tenant_license_id = lic.id

        await self._session.flush()
        await self._session.refresh(request_row)
        return self._build_activation_request_response(request_row)

    async def _apply_seat_change_payment_to_license(
        self,
        request_row: LicenseActivationRequest,
        license_row: TenantLicense,
    ) -> None:
        add = float(request_row.total_amount or 0)
        license_row.seat_count = int(request_row.seat_count or 0)
        license_row.subtotal_amount = float(license_row.subtotal_amount or 0) + add
        license_row.total_amount = float(license_row.total_amount or 0) + add
        prev = dict(license_row.pricing_snapshot or {})
        prev["seat_change_request_id"] = str(request_row.id)
        prev["source"] = "seat_change"
        license_row.pricing_snapshot = prev

        tenant = await self._session.get(Tenant, request_row.tenant_id)
        if tenant:
            tenant.seat_limit = int(request_row.seat_count or 0)
        await self._session.flush()
        await self._session.refresh(license_row)

    async def _apply_renewal_to_license(
        self,
        request_row: LicenseActivationRequest,
        license_row: TenantLicense,
    ) -> None:
        license_row.ends_at = request_row.ends_at
        license_row.seat_count = int(request_row.seat_count or 0)
        license_row.package_name_snapshot = request_row.package_name_snapshot
        license_row.selected_packages = list(request_row.selected_packages or [])
        license_row.selected_items = list(request_row.selected_items or [])
        license_row.subtotal_amount = float(request_row.total_amount or 0)
        license_row.total_amount = float(request_row.total_amount or 0)
        license_row.currency = request_row.currency
        license_row.payment_method = request_row.payment_method
        prev = dict(license_row.pricing_snapshot or {})
        prev["renewal_request_id"] = str(request_row.id)
        prev["source"] = "license_renewal"
        license_row.pricing_snapshot = prev

        tenant = await self._session.get(Tenant, request_row.tenant_id)
        if tenant:
            tenant.seat_limit = int(request_row.seat_count or 0)
            tenant.license_package_name = request_row.package_name_snapshot
            tenant.license_end_at = request_row.ends_at
        await self._session.flush()
        await self._session.refresh(license_row)

    async def _apply_addon_to_license(
        self,
        request_row: LicenseActivationRequest,
        license_row: TenantLicense,
    ) -> None:
        existing_items_raw = list(license_row.selected_items or [])
        new_items_raw = list(request_row.selected_items or [])
        existing_perm = {
            str(i.get("permission_key", ""))
            for i in existing_items_raw
            if isinstance(i, dict) and i.get("permission_key")
        }
        merged_items: list[dict] = [i for i in existing_items_raw if isinstance(i, dict)]
        for it in new_items_raw:
            if not isinstance(it, dict):
                continue
            row = it
            pk = str(row.get("permission_key") or "")
            if pk and pk not in existing_perm:
                merged_items.append(row)
                existing_perm.add(pk)

        merged_packages = self._merge_selected_package_rows(
            list(license_row.selected_packages or []),
            list(request_row.selected_packages or []),
        )
        add_total = float(request_row.total_amount or 0)
        license_row.selected_items = merged_items
        license_row.selected_packages = merged_packages
        license_row.subtotal_amount = float(license_row.subtotal_amount or 0) + add_total
        license_row.total_amount = float(license_row.total_amount or 0) + add_total
        old_name = str(license_row.package_name_snapshot or "").strip()
        new_snap = str(request_row.package_name_snapshot or "").strip()
        if new_snap:
            license_row.package_name_snapshot = f"{old_name} + {new_snap}" if old_name else new_snap
        prev = dict(license_row.pricing_snapshot or {})
        prev["addon_request_id"] = str(request_row.id)
        prev["source"] = "license_addon"
        license_row.pricing_snapshot = prev
        await self._session.flush()
        await self._session.refresh(license_row)

    async def review_activation_request(
        self,
        request_id: uuid.UUID,
        body: LicenseActivationRequestReview,
    ) -> LicenseActivationRequestResponse:
        row = await self._session.get(LicenseActivationRequest, request_id)
        if not row:
            raise ERPException(status_code=404, detail="Ödeme onayı kaydı bulunamadı.")
        if row.status != "pending":
            raise ERPException(status_code=400, detail="Bu ödeme kaydı zaten işlenmiş.")

        row.status = body.status
        row.admin_notes = body.admin_notes
        row.reviewed_at = datetime.now(UTC)

        if body.status == "approved":
            if row.renewal_base_license_id:
                base = await self._session.get(TenantLicense, row.renewal_base_license_id)
                if not base or base.tenant_id != row.tenant_id:
                    raise ERPException(status_code=400, detail="Yenileme kaydı geçersiz.")
                active = await self.get_active_license(row.tenant_id)
                if not active or active.id != base.id:
                    raise ERPException(status_code=400, detail="Yenilenecek aktif lisans bulunamadı.")
                if getattr(row, "request_kind", None) == LICENSE_REQUEST_KIND_SEAT_CHANGE:
                    await self._apply_seat_change_payment_to_license(row, base)
                elif getattr(row, "renewal_quote_mode", None) == LicenseRenewalMode.ADDON_CATALOG:
                    await self._apply_addon_to_license(row, base)
                else:
                    await self._apply_renewal_to_license(row, base)
                row.tenant_license_id = base.id
            else:
                if await self.get_active_license(row.tenant_id):
                    raise ERPException(status_code=400, detail="Şirket lisansı zaten aktif.")
                license_row = await self._activate_company_license(row)
                row.tenant_license_id = license_row.id

        await self._session.flush()
        await self._session.refresh(row)
        return self._build_activation_request_response(row)

    async def _activate_company_license(self, request_row: LicenseActivationRequest) -> TenantLicense:
        tenant = await self._session.get(Tenant, request_row.tenant_id)
        if not tenant:
            raise ERPException(status_code=404, detail="Şirket bulunamadı.")

        license_row = TenantLicense(
            tenant_id=request_row.tenant_id,
            package_name_snapshot=request_row.package_name_snapshot,
            status="active",
            seat_count=request_row.seat_count,
            currency=request_row.currency,
            payment_method=request_row.payment_method,
            starts_at=request_row.starts_at,
            ends_at=request_row.ends_at,
            subtotal_amount=request_row.total_amount,
            total_amount=request_row.total_amount,
            selected_packages=list(request_row.selected_packages or []),
            pricing_snapshot={
                "payment_request_id": str(request_row.id),
                "source": "license_activation_request",
            },
            selected_items=list(request_row.selected_items or []),
        )
        self._session.add(license_row)
        tenant.seat_limit = request_row.seat_count
        tenant.license_package_name = request_row.package_name_snapshot
        tenant.license_start_at = request_row.starts_at
        tenant.license_end_at = request_row.ends_at
        await self._session.flush()
        await self._session.refresh(license_row)
        return license_row

    def _build_company_license_summary(
        self,
        row: TenantLicense | None,
        *,
        used_seat_count: int,
    ) -> CompanyLicenseSummary | None:
        if not row:
            return None
        remaining_seat_count = max(int(row.seat_count or 0) - used_seat_count, 0)
        return CompanyLicenseSummary(
            id=row.id,
            currency=row.currency,
            payment_method=row.payment_method,
            seat_count=int(row.seat_count or 0),
            used_seat_count=used_seat_count,
            remaining_seat_count=remaining_seat_count,
            starts_at=row.starts_at,
            ends_at=row.ends_at,
            subtotal_amount=float(row.subtotal_amount or 0),
            total_amount=float(row.total_amount or 0),
            selected_packages=self._selected_packages_from_row(row.selected_packages),
            selected_items=self._selected_items_from_row(row.selected_items),
        )

    def _build_activation_request_response(
        self,
        row: LicenseActivationRequest,
    ) -> LicenseActivationRequestResponse:
        return LicenseActivationRequestResponse(
            id=row.id,
            tenant_id=row.tenant_id,
            package_name=row.package_name_snapshot,
            status=row.status,
            currency=row.currency,
            payment_method=row.payment_method,
            seat_count=int(row.seat_count or 0),
            total_amount=float(row.total_amount or 0),
            starts_at=row.starts_at,
            ends_at=row.ends_at,
            selected_items=self._selected_items_from_row(row.selected_items),
            selected_packages=self._selected_packages_from_row(row.selected_packages),
            admin_notes=row.admin_notes,
            created_at=row.created_at,
            reviewed_at=row.reviewed_at,
            is_renewal=bool(getattr(row, "renewal_base_license_id", None)),
            renewal_quote_mode=getattr(row, "renewal_quote_mode", None),
            request_kind=getattr(row, "request_kind", None),
        )

    def _build_registration_quote_summary(
        self,
        row: RegistrationPackageSelection | None,
    ) -> RegistrationQuoteSummary | None:
        if not row:
            return None
        return RegistrationQuoteSummary(
            currency=row.currency,
            duration_months=int(row.duration_months or 0),
            subtotal_amount=float(row.subtotal_amount or 0),
            total_amount=float(row.total_amount or 0),
            selected_packages=self._selected_packages_from_row(row.selected_packages),
            selected_items=self._selected_items_from_row(row.selected_items),
        )

    async def _get_registration_selection(
        self,
        registration_id: uuid.UUID,
    ) -> RegistrationPackageSelection | None:
        result = await self._session.execute(
            select(RegistrationPackageSelection).where(
                RegistrationPackageSelection.registration_id == registration_id,
            ),
        )
        return result.scalar_one_or_none()

    async def _get_registration_for_tenant(
        self,
        tenant_id: uuid.UUID,
    ) -> RegistrationRequest | None:
        result = await self._session.execute(
            select(RegistrationRequest)
            .where(RegistrationRequest.tenant_id == tenant_id)
            .order_by(RegistrationRequest.created_at.desc()),
        )
        return result.scalars().first()

    async def _get_registration_selection_for_tenant(
        self,
        tenant_id: uuid.UUID,
    ) -> RegistrationPackageSelection | None:
        result = await self._session.execute(
            select(RegistrationPackageSelection)
            .join(
                RegistrationRequest,
                RegistrationPackageSelection.registration_id == RegistrationRequest.id,
            )
            .where(RegistrationRequest.tenant_id == tenant_id)
            .order_by(RegistrationRequest.created_at.desc()),
        )
        return result.scalars().first()

    async def _get_pending_activation_request(
        self,
        tenant_id: uuid.UUID,
    ) -> LicenseActivationRequest | None:
        result = await self._session.execute(
            select(LicenseActivationRequest)
            .where(
                LicenseActivationRequest.tenant_id == tenant_id,
                LicenseActivationRequest.status == "pending",
            )
            .order_by(LicenseActivationRequest.created_at.desc()),
        )
        return result.scalars().first()

    async def _get_user_snapshot(self, *, schema_name: str, user_id: uuid.UUID):
        self._assert_schema_name(schema_name)
        result = await self._session.execute(
            text(
                f'SELECT id, email, full_name, is_active, is_superuser, '
                f'COALESCE(is_primary_admin, false) AS is_primary_admin, permissions '
                f'FROM "{schema_name}".users WHERE id = :user_id'
            ),
            {"user_id": str(user_id)},
        )
        return result.mappings().first()

    async def _count_tenant_users(self, schema_name: str) -> int:
        self._assert_schema_name(schema_name)
        result = await self._session.execute(
            text(f'SELECT COUNT(*) AS total_count FROM "{schema_name}".users'),
        )
        row = result.mappings().one()
        return int(row["total_count"] or 0)

    @staticmethod
    def _selected_items_from_row(items: list[dict] | None) -> list[PackageQuoteLineResponse]:
        return [PackageQuoteLineResponse.model_validate(item) for item in list(items or [])]

    @staticmethod
    def _selected_packages_from_row(packages: list[dict] | None) -> list[PackageQuotePackageResponse]:
        return [PackageQuotePackageResponse.model_validate(item) for item in list(packages or [])]

    @staticmethod
    def _permission_keys_from_items(items: list[dict] | None) -> list[str]:
        keys: list[str] = []
        for item in list(items or []):
            permission_key = str(item.get("permission_key") or "").strip()
            if permission_key:
                keys.append(permission_key)
        return keys

    @staticmethod
    def _package_name_from_packages(packages: list[PackageQuotePackageResponse]) -> str:
        names = [package.package_name for package in packages if package.package_name]
        return ", ".join(names) if names else "Özel seçim"

    @staticmethod
    def _assert_schema_name(schema_name: str) -> None:
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise ERPException(status_code=400, detail="Geçersiz tenant şeması.")

    @staticmethod
    def _add_months(value: datetime, months: int) -> datetime:
        month_index = (value.month - 1) + months
        year = value.year + (month_index // 12)
        month = (month_index % 12) + 1
        day = min(value.day, calendar.monthrange(year, month)[1])
        return value.replace(year=year, month=month, day=day)
