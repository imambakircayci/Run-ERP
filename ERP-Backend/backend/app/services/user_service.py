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
from app.schemas.user import PasswordChange, UserCreate, UserUpdate
from app.services.global_user_email_service import GlobalUserEmailService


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
        await self._apply_tenant_search_path(schema_name)
        await self._assert_active_seat_available(tenant_id=tenant_id, schema_name=schema_name)

        effective_permissions = []
        if not data.is_superuser:
            effective_permissions = await self._cap_permissions_to_primary_access(
                schema_name=schema_name,
                permissions=normalize_permissions(data.permissions),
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

        if "email" in update_data:
            email_norm = normalize_email(str(update_data["email"]))
            update_data["email"] = email_norm
            if email_norm != user.email:
                await GlobalUserEmailService(self._session).assert_email_unique_globally(
                    email_norm,
                    allow_tenant_id=tenant_id,
                    allow_user_id=user_id,
                )
                await self._apply_tenant_search_path(schema_name)

        if "permissions" in update_data:
            update_data["permissions"] = await self._cap_permissions_to_primary_access(
                schema_name=schema_name,
                permissions=normalize_permissions(update_data["permissions"]),
            )

        effective_superuser = update_data.get("is_superuser", user.is_superuser)
        if effective_superuser:
            update_data["permissions"] = []

        next_is_active = update_data.get("is_active", user.is_active)
        if not user.is_active and next_is_active:
            await self._assert_active_seat_available(
                tenant_id=tenant_id,
                schema_name=schema_name,
            )

        return await self._repo.update(user, update_data)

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

    async def delete_user(self, user_id: uuid.UUID) -> bool:
        user = await self._repo.get_by_id(user_id)
        if not user:
            return False
        await self._repo.delete(user)
        return True

    async def _assert_active_seat_available(
        self, *, tenant_id: uuid.UUID, schema_name: str,
    ) -> None:
        tenant = await self._tenant_repo.get_by_id(tenant_id)
        if not tenant:
            raise ERPException(status_code=404, detail="Tenant bulunamadı.")

        result = await self._session.execute(
            text(
                f'SELECT COUNT(*) FROM "{schema_name}".users WHERE is_active = true'
            ),
        )
        active_user_count = int(result.scalar_one() or 0)

        if active_user_count >= tenant.seat_limit:
            raise ERPException(
                status_code=400,
                detail="Aktif kullanıcı hakkı dolu. Yeni kullanıcı eklemek veya aktife almak için hak artırılmalı ya da başka bir kullanıcı pasife alınmalıdır.",
            )

    async def _cap_permissions_to_primary_access(
        self, *, schema_name: str, permissions: list[str],
    ) -> list[str]:
        result = await self._session.execute(
            text(
                f'SELECT is_superuser, permissions FROM "{schema_name}".users '
                'ORDER BY created_at ASC LIMIT 1'
            ),
        )
        row = result.mappings().first()
        if not row or row["is_superuser"]:
            return permissions

        allowed_set = set(normalize_permissions(list(row["permissions"] or [])))
        return [permission for permission in permissions if permission in allowed_set]
