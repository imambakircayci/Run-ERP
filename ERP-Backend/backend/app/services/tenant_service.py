import json
import secrets
import uuid
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import (
    SCHEMA_NAME_PATTERN,
    TENANT_SCHEMA_PREFIX,
    generate_slug,
    normalize_email,
)
from app.core.system_uoms import ensure_system_units_of_measure
from app.core.exceptions import DuplicateRecordError
from app.core.permissions import normalize_permissions
from app.core.security import hash_password
from app.db.base import TenantBase
from app.db.session import engine
from app.models.tenant import Tenant
from app.repositories.registration_repository import RegistrationRepository
from app.repositories.tenant_repository import TenantRepository
from app.schemas.tenant import (
    TenantAdminListItem,
    TenantCreate,
    TenantCurrentSummary,
    TenantPrimaryUserSummary,
    TenantResponse,
    TenantUsageStats,
    TenantUserOverviewItem,
    TenantUsersOverviewResponse,
)
from app.services.global_user_email_service import GlobalUserEmailService


def _dedupe_preserve_order(values: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for v in values:
        v = v.strip()
        if v and v not in seen:
            seen.add(v)
            out.append(v)
    return out


def _package_names_from_company_license(company) -> list[str]:
    if not company:
        return []
    names: list[str] = []
    for p in company.selected_packages or []:
        if isinstance(p, dict):
            n = (p.get("package_name") or "").strip()
            if n:
                names.append(n)
    return _dedupe_preserve_order(names)


def _groups_from_item_dicts(items: list | None) -> list[str]:
    groups: list[str] = []
    for it in items or []:
        if isinstance(it, dict):
            g = (it.get("group") or "").strip()
            if g:
                groups.append(g)
    return _dedupe_preserve_order(groups)


@dataclass(frozen=True)
class UserCounts:
    total: int
    active: int
    passive: int


class TenantService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = TenantRepository(session)

    async def create_tenant(
        self,
        data: TenantCreate,
        *,
        must_change_password: bool = False,
        admin_is_superuser: bool = True,
        admin_permissions: list[str] | None = None,
    ) -> Tenant:
        await GlobalUserEmailService(self._session).assert_email_unique_globally(
            normalize_email(str(data.admin_email)),
        )

        schema_name = f"{TENANT_SCHEMA_PREFIX}{uuid.uuid4().hex[:12]}"

        existing = await self._repo.get_by_schema_name(schema_name)
        if existing:
            raise DuplicateRecordError("Bu tenant zaten mevcut.")

        slug = await self._generate_unique_slug(data.name)

        await self._create_schema_and_tables(schema_name)

        tenant = Tenant(
            name=data.name,
            slug=slug,
            schema_name=schema_name,
            api_key=secrets.token_urlsafe(32),
            seat_limit=0,
        )
        tenant = await self._repo.create(tenant)

        await self._create_admin_user(
            schema_name=schema_name,
            email=data.admin_email,
            password=data.admin_password,
            full_name=data.admin_full_name,
            must_change_password=must_change_password,
            is_superuser=admin_is_superuser,
            is_primary_admin=True,
            permissions=admin_permissions or [],
        )

        return tenant

    async def list_tenants(self) -> list[Tenant]:
        """Sistem yönetimi: aktif ve pasif tüm tenant kayıtları."""
        return await self._repo.get_all_tenants()

    async def list_tenants_for_admin(self) -> list[TenantAdminListItem]:
        """Admin paneli: tenant + varsa onaylanan başvurudan iletişim bilgisi."""
        tenants = await self._repo.get_all_tenants()
        reg_repo = RegistrationRepository(self._session)
        items: list[TenantAdminListItem] = []
        for t in tenants:
            reg = await reg_repo.get_by_tenant_id(t.id)
            base = TenantResponse.model_validate(t)
            stats = await self.get_tenant_usage_stats(t)
            primary_user = await self.get_primary_user_summary(t)
            items.append(
                TenantAdminListItem(
                    **base.model_dump(),
                    registration_contact_email=reg.contact_email if reg else None,
                    registration_contact_name=reg.contact_name if reg else None,
                    registration_package_name=reg.selected_package_name if reg else None,
                    requested_user_count=int(reg.requested_user_count) if reg else 0,
                    total_user_count=stats.total_user_count,
                    active_user_count=stats.active_user_count,
                    passive_user_count=stats.passive_user_count,
                    primary_user=primary_user,
                ),
            )
        return items

    async def get_tenant(self, tenant_id: uuid.UUID) -> Tenant | None:
        return await self._repo.get_by_id(tenant_id)

    async def get_screen_override_route_ids(self, tenant_id: uuid.UUID) -> list[str] | None:
        tenant = await self._repo.get_by_id(tenant_id)
        if not tenant:
            return None
        return _dedupe_preserve_order(list(tenant.screen_override_route_ids or []))

    async def update_screen_override_route_ids(
        self,
        tenant_id: uuid.UUID,
        route_ids: list[str],
    ) -> Tenant | None:
        tenant = await self._repo.get_by_id(tenant_id)
        if not tenant:
            return None

        normalized = _dedupe_preserve_order(route_ids)
        await self._repo.update(
            tenant,
            {"screen_override_route_ids": normalized},
        )
        await self._session.refresh(tenant)
        return tenant

    async def update_tenant(
        self,
        tenant_id: uuid.UUID,
        *,
        is_active: bool | None = None,
        primary_user_is_superuser: bool | None = None,
        primary_user_permissions: list[str] | None = None,
    ) -> Tenant | None:
        tenant = await self._repo.get_by_id(tenant_id)
        if not tenant:
            return None

        update_data: dict[str, object] = {}
        if is_active is not None:
            update_data["is_active"] = is_active

        if update_data:
            await self._repo.update(tenant, update_data)

        if is_active is not None:
            await self._set_all_user_status(
                schema_name=tenant.schema_name,
                is_active=is_active,
            )

        if primary_user_is_superuser is not None or primary_user_permissions is not None:
            await self._update_primary_user_access(
                schema_name=tenant.schema_name,
                is_superuser=primary_user_is_superuser,
                permissions=primary_user_permissions,
            )

        await self._session.refresh(tenant)
        return tenant

    async def get_tenant_current_summary(
        self, tenant_id: uuid.UUID,
    ) -> TenantCurrentSummary | None:
        tenant = await self._repo.get_by_id(tenant_id)
        if not tenant:
            return None

        stats = await self.get_tenant_usage_stats(tenant)
        return TenantCurrentSummary(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            license_package_name=tenant.license_package_name,
            license_start_at=tenant.license_start_at,
            license_end_at=tenant.license_end_at,
            is_active=tenant.is_active,
            total_user_count=stats.total_user_count,
            active_user_count=stats.active_user_count,
            passive_user_count=stats.passive_user_count,
        )

    async def get_tenant_usage_stats(self, tenant: Tenant) -> TenantUsageStats:
        counts = await self._get_user_counts(tenant.schema_name)
        return TenantUsageStats(
            total_user_count=counts.total,
            active_user_count=counts.active,
            passive_user_count=counts.passive,
        )

    async def get_primary_user_summary(
        self, tenant: Tenant,
    ) -> TenantPrimaryUserSummary | None:
        row = await self._get_primary_user_row(tenant.schema_name)
        if not row:
            return None

        return TenantPrimaryUserSummary(
            id=row["id"],
            email=row["email"],
            full_name=row["full_name"],
            is_active=row["is_active"],
            is_superuser=row["is_superuser"],
            permissions=list(row["permissions"] or []),
            created_at=row["created_at"],
        )

    async def _generate_unique_slug(self, name: str) -> str:
        """Şirket adından benzersiz slug üretir. Çakışma varsa sonuna sayı ekler."""
        base_slug = generate_slug(name)
        slug = base_slug
        counter = 1
        while await self._repo.get_by_slug(slug):
            slug = f"{base_slug}-{counter}"
            counter += 1
        return slug

    @staticmethod
    async def _create_schema_and_tables(schema_name: str) -> None:
        """Şema + tabloları tek bağlantıda oluşturur ve commit eder."""
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise ValueError(f"Geçersiz şema adı: {schema_name}")

        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema_name}"'))
            await conn.execute(text(f'SET search_path TO "{schema_name}"'))
            await conn.run_sync(TenantBase.metadata.create_all)
            await ensure_system_units_of_measure(conn, schema_name)
            await conn.execute(
                text(
                    f'INSERT INTO "{schema_name}".branches (id, code, name, is_active) '
                    "SELECT gen_random_uuid(), 'MAIN', 'Merkez', true "
                    f'WHERE NOT EXISTS (SELECT 1 FROM "{schema_name}".branches LIMIT 1)',
                ),
            )
            await conn.execute(text("SET search_path TO public"))

    async def _create_admin_user(
        self,
        *,
        schema_name: str,
        email: str,
        password: str,
        full_name: str,
        must_change_password: bool = False,
        is_superuser: bool = True,
        is_primary_admin: bool = False,
        permissions: list[str] | None = None,
    ) -> None:
        """Yeni tenant şemasında ilk admin kullanıcısını oluşturur."""
        hashed = hash_password(password)
        admin_email = normalize_email(email)
        normalized_permissions = [] if is_superuser else normalize_permissions(permissions or [])
        await self._session.execute(
            text(
                f'INSERT INTO "{schema_name}".users '
                "(id, email, hashed_password, full_name, is_active, is_superuser, is_primary_admin, permissions, must_change_password, email_verified) "
                "VALUES (:id, :email, :hashed_password, :full_name, true, :is_superuser, :is_primary_admin, CAST(:permissions AS jsonb), :must_change_password, false)"
            ),
            {
                "id": str(uuid.uuid4()),
                "email": admin_email,
                "hashed_password": hashed,
                "full_name": full_name,
                "is_superuser": is_superuser,
                "is_primary_admin": is_primary_admin,
                "permissions": json.dumps(normalized_permissions),
                "must_change_password": must_change_password,
            },
        )

    async def _set_all_user_status(self, *, schema_name: str, is_active: bool) -> None:
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise ValueError(f"Geçersiz şema adı: {schema_name}")

        await self._session.execute(
            text(
                f'UPDATE "{schema_name}".users '
                "SET is_active = :is_active, updated_at = NOW()"
            ),
            {"is_active": is_active},
        )

    async def _get_user_counts(self, schema_name: str) -> UserCounts:
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise ValueError(f"Geçersiz şema adı: {schema_name}")

        result = await self._session.execute(
            text(
                f'SELECT '
                'COUNT(*) AS total_count, '
                'COUNT(*) FILTER (WHERE is_active) AS active_count, '
                'COUNT(*) FILTER (WHERE NOT is_active) AS passive_count '
                f'FROM "{schema_name}".users'
            ),
        )
        row = result.mappings().one()
        return UserCounts(
            total=int(row["total_count"] or 0),
            active=int(row["active_count"] or 0),
            passive=int(row["passive_count"] or 0),
        )

    async def _get_primary_user_row(self, schema_name: str):
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise ValueError(f"Geçersiz şema adı: {schema_name}")

        result = await self._session.execute(
            text(
                f'SELECT id, email, full_name, is_active, is_superuser, permissions, created_at '
                f'FROM "{schema_name}".users '
                'ORDER BY created_at ASC LIMIT 1'
            ),
        )
        return result.mappings().first()

    async def _update_primary_user_access(
        self,
        *,
        schema_name: str,
        is_superuser: bool | None,
        permissions: list[str] | None,
    ) -> None:
        row = await self._get_primary_user_row(schema_name)
        if not row:
            raise ValueError("Şirketin düzenlenebilir bir kullanıcısı bulunamadı.")

        effective_is_superuser = (
            is_superuser if is_superuser is not None else bool(row["is_superuser"])
        )
        current_permissions = list(row["permissions"] or [])
        effective_permissions = (
            [] if effective_is_superuser else normalize_permissions(
                permissions if permissions is not None else current_permissions,
            )
        )

        await self._session.execute(
            text(
                f'UPDATE "{schema_name}".users '
                'SET is_superuser = :is_superuser, '
                'permissions = CAST(:permissions AS jsonb), '
                'updated_at = NOW() '
                'WHERE id = :user_id'
            ),
            {
                "user_id": str(row["id"]),
                "is_superuser": effective_is_superuser,
                "permissions": json.dumps(effective_permissions),
            },
        )

        await self._sync_non_primary_user_permissions(
            schema_name=schema_name,
            allowed_permissions=effective_permissions,
            primary_is_superuser=effective_is_superuser,
            primary_user_id=str(row["id"]),
        )

    async def _sync_non_primary_user_permissions(
        self,
        *,
        schema_name: str,
        allowed_permissions: list[str],
        primary_is_superuser: bool,
        primary_user_id: str,
    ) -> None:
        if primary_is_superuser:
            return

        result = await self._session.execute(
            text(
                f'SELECT id, permissions, is_superuser FROM "{schema_name}".users '
                'WHERE id != :primary_user_id'
            ),
            {"primary_user_id": primary_user_id},
        )
        rows = result.mappings().all()
        allowed_set = set(allowed_permissions)

        for row in rows:
            if row["is_superuser"]:
                continue

            current_permissions = normalize_permissions(list(row["permissions"] or []))
            capped_permissions = [permission for permission in current_permissions if permission in allowed_set]

            await self._session.execute(
                text(
                    f'UPDATE "{schema_name}".users '
                    'SET permissions = CAST(:permissions AS jsonb), updated_at = NOW() '
                    'WHERE id = :user_id'
                ),
                {
                    "user_id": str(row["id"]),
                    "permissions": json.dumps(capped_permissions),
                },
            )

    async def get_tenant_users_overview(
        self,
        tenant_id: uuid.UUID,
    ) -> TenantUsersOverviewResponse | None:
        """Admin panel: tenant kullanicilari ve yetki ozetleri."""
        tenant = await self._repo.get_by_id(tenant_id)
        if not tenant:
            return None
        if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
            return None

        from app.services.tenant_license_service import TenantLicenseService

        tls = TenantLicenseService(self._session)
        company = await tls.get_active_license(tenant_id)
        company_pkg_names = _package_names_from_company_license(company)
        company_groups = _groups_from_item_dicts(
            list(company.selected_items) if company else None,
        )

        result = await self._session.execute(
            text(
                f'SELECT id, email, full_name, is_active, '
                f'COALESCE(is_primary_admin, false) AS is_primary_admin, '
                f'permissions '
                f'FROM "{tenant.schema_name}".users ORDER BY created_at ASC'
            ),
        )
        rows = result.mappings().all()

        items: list[TenantUserOverviewItem] = []
        active_n = 0
        passive_n = 0
        for row in rows:
            uid = row["id"]
            is_act = bool(row["is_active"])
            if is_act:
                active_n += 1
            else:
                passive_n += 1
            is_primary = bool(row["is_primary_admin"])

            if is_primary:
                pkg_txt = ", ".join(company_pkg_names) if company_pkg_names else "Sirket sozlesmesi"
                mod_txt = ", ".join(company_groups) if company_groups else "—"
                lic_txt = (
                    "Sirket lisansi aktif"
                    if company
                    else "Lisans baslatmayi bekliyor"
                )
            else:
                assigned_permissions = list(row["permissions"] or [])
                entitled_permissions = await tls.get_entitled_permissions_for_user(
                    tenant_id=tenant_id,
                    schema_name=tenant.schema_name,
                    user_id=uid,
                )
                company_items = list(company.selected_items or []) if company else []
                scoped_items = [
                    item
                    for item in company_items
                    if str(item.get("permission_key") or "").strip() in entitled_permissions
                ]
                pkg_txt = ", ".join(_dedupe_preserve_order([
                    str(item.get("package_name") or "").strip() for item in scoped_items
                    if str(item.get("package_name") or "").strip()
                ])) or "—"
                mod_txt = ", ".join(_groups_from_item_dicts(scoped_items)) or "—"
                if not company:
                    lic_txt = "Sirket lisansi aktif degil"
                elif assigned_permissions:
                    lic_txt = "Yetki atanmis"
                else:
                    lic_txt = "Temel erisim"

            items.append(
                TenantUserOverviewItem(
                    user_id=uid,
                    email=str(row["email"] or ""),
                    full_name=str(row["full_name"] or ""),
                    is_active=is_act,
                    is_primary_admin=is_primary,
                    packages_text=pkg_txt,
                    modules_text=mod_txt,
                    license_status_text=lic_txt,
                ),
            )

        return TenantUsersOverviewResponse(
            total_users=len(items),
            active_users=active_n,
            passive_users=passive_n,
            users=items,
        )
