from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
from app.core.exceptions import AmbiguousEmailTenantError, InvalidCredentialsError
from app.models.tenant import Tenant
from app.repositories.tenant_repository import TenantRepository
from app.repositories.user_repository import UserRepository


class LoginTenantResolutionService:
    """Girişte e-posta adresine göre ilgili tenant şemasını bulur."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._tenant_repo = TenantRepository(session)
        self._user_repo = UserRepository(session)

    async def resolve_tenant_for_email(self, email: str) -> Tenant:
        normalized = normalize_email(email)
        tenants = await self._tenant_repo.get_active_tenants()
        matches: list[Tenant] = []

        try:
            for tenant in tenants:
                if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
                    continue
                await self._session.execute(
                    text(f'SET search_path TO "{tenant.schema_name}", public'),
                )
                user = await self._user_repo.get_by_email(normalized)
                if user is not None and user.is_active:
                    matches.append(tenant)

            if not matches:
                raise InvalidCredentialsError()
            if len(matches) > 1:
                raise AmbiguousEmailTenantError()
            return matches[0]
        finally:
            await self._session.execute(text('SET search_path TO public'))
