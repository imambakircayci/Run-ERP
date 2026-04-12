import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
from app.core.exceptions import ERPException, ForbiddenError, TenantAccessDeniedError
from app.core.permissions import normalize_permissions
from app.core.security import hash_password, validate_password_strength, verify_password
from app.models.tenant import Tenant
from app.models.user import User
from app.repositories.tenant_repository import TenantRepository
from app.repositories.user_repository import UserRepository
from app.core.ui_layout import filter_pinned_route_ids_for_user
from app.schemas.ui_layout import UiLayoutPatchRequest
from app.schemas.user import PasswordChange, UserCreate, UserUpdate
from app.services.global_user_email_service import GlobalUserEmailService
from app.services.tenant_license_service import TenantLicenseService


class UserService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = UserRepository(session)
        self._tenant_repo = TenantRepository(session)

    async def _apply_tenant_search_path(self, schema_name: str) -> None:
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise TenantAccessDeniedError()
        await self._session.execute(
            text(f'SET search_path TO "{schema_name}", public'),
        )

    async def create_user(
        self, data: UserCreate, *, tenant_id: uuid.UUID, schema_name: str,
    ) -> User:
        email_norm = normalize_email(str(data.email))
        await GlobalUserEmailService(self._session).assert_email_unique_globally(
            email_norm,
        )
        await self._ensure_company_license_allows_user_creation(
            tenant_id=tenant_id,
            schema_name=schema_name,
        )
        await self._apply_tenant_search_path(schema_name)

        effective_permissions = await self._cap_permissions_to_allowed_access(
            tenant_id=tenant_id,
            schema_name=schema_name,
            permissions=[] if data.is_superuser else normalize_permissions(data.permissions),
            is_superuser=data.is_superuser,
        )

        user = User(
            email=email_norm,
            hashed_password=hash_password(data.password),
            full_name=data.full_name,
            is_superuser=data.is_superuser,
            permissions=[] if data.is_superuser else effective_permissions,
        )
        return await self._repo.create(user)

    async def get_user(self, user_id: uuid.UUID) -> User | None:
        return await self._repo.get_by_id(user_id)

    async def list_users(
        self, *, skip: int = 0, limit: int = 100,
    ) -> list[User]:
        result = await self._repo.get_all(skip=skip, limit=limit)
        return list(result)

    async def update_user(
        self,
        user_id: uuid.UUID,
        data: UserUpdate,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
    ) -> User | None:
        user = await self._repo.get_by_id(user_id)
        if not user:
            return None

        update_data = data.model_dump(exclude_unset=True)
        new_password = update_data.pop("new_password", None)

        if user.is_primary_admin and (
            new_password is not None
            or (update_data.get("email") is not None)
        ):
            raise ForbiddenError(
                "Şirket yöneticisi e-posta ve şifresini bu API ile değiştiremez; "
                "hesap / güvenlik ekranını kullanın.",
            )

        password_applied = False

        if "email" in update_data:
            email_norm = normalize_email(str(update_data["email"]))
            update_data["email"] = email_norm
            if email_norm != user.email:
                if not new_password:
                    raise ForbiddenError(
                        "E-posta değişikliği için yeni şifre zorunludur; "
                        "eski e-posta ile giriş kapanır, kullanıcı yeni adres ve şifre kullanır.",
                    )
                if not validate_password_strength(new_password):
                    raise ForbiddenError(
                        "Yeni şifre en az 8 karakter olmalı; küçük harf, büyük harf, rakam ve "
                        "özel karakter içermelidir.",
                    )
                await GlobalUserEmailService(self._session).assert_email_unique_globally(
                    email_norm,
                    allow_tenant_id=tenant_id,
                    allow_user_id=user_id,
                )
                await self._apply_tenant_search_path(schema_name)
                update_data["hashed_password"] = hash_password(new_password)
                update_data["email_verified"] = False
                update_data["must_change_password"] = False
                password_applied = True

        if new_password is not None and not password_applied:
            if not validate_password_strength(new_password):
                raise ForbiddenError(
                    "Yeni şifre en az 8 karakter olmalı; küçük harf, büyük harf, rakam ve "
                    "özel karakter içermelidir.",
                )
            update_data["hashed_password"] = hash_password(new_password)
            update_data["must_change_password"] = False

        if "permissions" in update_data:
            update_data["permissions"] = await self._cap_permissions_to_allowed_access(
                tenant_id=tenant_id,
                schema_name=schema_name,
                permissions=normalize_permissions(update_data["permissions"]),
                is_superuser=bool(update_data.get("is_superuser", user.is_superuser)),
            )

        if update_data.get("is_active") is True and not user.is_active:
            await self._ensure_activate_fits_seat_limit(
                tenant_id=tenant_id,
                schema_name=schema_name,
            )

        effective_superuser = update_data.get("is_superuser", user.is_superuser)
        if effective_superuser:
            update_data["permissions"] = []

        return await self._repo.update(user, update_data)

    async def update_my_ui_layout(
        self,
        user: User,
        body: UiLayoutPatchRequest,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
    ) -> User:
        existing: dict = dict(user.ui_layout) if isinstance(user.ui_layout, dict) else {}
        if not existing.get("version"):
            existing["version"] = 1
        sections: dict = dict(existing.get("sections") or {})

        for section_key, sec in body.sections.items():
            filtered = await filter_pinned_route_ids_for_user(
                session=self._session,
                tenant_id=tenant_id,
                schema_name=schema_name,
                user=user,
                route_ids=list(sec.pinned_route_ids),
            )
            sections[section_key] = {"pinned_route_ids": filtered}

        existing["sections"] = sections
        return await self._repo.update(user, {"ui_layout": existing})

    async def change_password(
        self, user_id: uuid.UUID, data: PasswordChange,
    ) -> None:
        user = await self._repo.get_by_id(user_id)
        if not user:
            raise ForbiddenError("Kullanıcı bulunamadı.")

        if not verify_password(data.current_password, user.hashed_password):
            raise ForbiddenError("Mevcut şifre yanlış.")

        if not validate_password_strength(data.new_password):
            raise ForbiddenError(
                "Yeni şifre en az 8 karakter olmalı; küçük harf, büyük harf, rakam ve "
                "özel karakter içermelidir.",
            )

        await self._repo.update(user, {
            "hashed_password": hash_password(data.new_password),
            "must_change_password": False,
        })

    async def delete_user(self, user_id: uuid.UUID, *, schema_name: str) -> bool:
        await self._apply_tenant_search_path(schema_name)
        user = await self._repo.get_by_id(user_id)
        if not user:
            return False
        if user.is_primary_admin:
            raise ForbiddenError("Şirket yöneticisi silinemez.")
        await self._repo.delete(user)
        return True

    async def _count_active_users(self, schema_name: str) -> int:
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise TenantAccessDeniedError()
        result = await self._session.execute(
            text(f'SELECT COUNT(*) AS c FROM "{schema_name}".users WHERE is_active = true'),
        )
        return int(result.mappings().one()["c"] or 0)

    async def _cap_permissions_to_allowed_access(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
        permissions: list[str],
        is_superuser: bool,
    ) -> list[str]:
        primary_row = await self._session.execute(
            text(
                f'SELECT id, is_superuser, permissions FROM "{schema_name}".users '
                'WHERE is_primary_admin = true ORDER BY created_at ASC LIMIT 1'
            ),
        )
        primary = primary_row.mappings().first()
        entitled_permissions = await TenantLicenseService(self._session).get_entitled_permissions_for_user(
            tenant_id=tenant_id,
            schema_name=schema_name,
            user_id=primary["id"] if primary else uuid.UUID(int=0),
        ) if primary else set()
        requested_permissions = entitled_permissions if is_superuser else {
            permission for permission in permissions if permission in entitled_permissions
        }
        if not primary or primary["is_superuser"]:
            return list(requested_permissions)

        # Şirket yöneticisinin paket kapsamı, kayıtlı permissions alanından değil
        # aktif şirket lisansından hesaplanır. Aksi halde atanabilir paket izinleri
        # burada yanlislikla bosaltilir.
        allowed_set = set(normalize_permissions(list(entitled_permissions)))
        return [permission for permission in requested_permissions if permission in allowed_set]

    async def _ensure_company_license_allows_user_creation(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
    ) -> None:
        company_license = await TenantLicenseService(self._session).get_active_license(tenant_id)
        if not company_license:
            raise ForbiddenError("Lisans ödemesi tamamlanmadan kullanıcı oluşturulamaz.")
        current_user_count = await self._get_tenant_user_count(schema_name)
        if current_user_count >= int(company_license.seat_count or 0):
            raise ForbiddenError("Satın alınan kullanıcı limitine ulaşıldı.")

    async def _get_tenant_user_count(self, schema_name: str) -> int:
        if not SCHEMA_NAME_PATTERN.match(schema_name):
            raise TenantAccessDeniedError()
        result = await self._session.execute(
            text(f'SELECT COUNT(*) AS total_count FROM "{schema_name}".users'),
        )
        row = result.mappings().one()
        return int(row["total_count"] or 0)

    async def _ensure_activate_fits_seat_limit(
        self,
        *,
        tenant_id: uuid.UUID,
        schema_name: str,
    ) -> None:
        company_license = await TenantLicenseService(self._session).get_active_license(tenant_id)
        if not company_license:
            raise ForbiddenError("Lisans aktif olmadan kullanıcı aktifleştirilemez.")
        active_now = await self._count_active_users(schema_name)
        if active_now + 1 > int(company_license.seat_count or 0):
            raise ForbiddenError(
                "Aktif kullanıcı sayısı lisans kotasını aşamaz. Önce pasif kullanıcı azaltın veya lisansı yükseltin.",
            )
