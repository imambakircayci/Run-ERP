import uuid

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
from app.core.exceptions import DuplicateRecordError
from app.repositories.tenant_repository import TenantRepository
from app.repositories.user_repository import UserRepository

_DUPLICATE_EMAIL_MSG = (
    "Bu e-posta adresi başka bir şirket hesabında zaten kayıtlı; "
    "sistemde e-posta başına yalnızca bir hesap olabilir."
)


class GlobalUserEmailService:
    """Tüm tenant şemalarında kullanıcı e-postası tekilliğini doğrular."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._tenant_repo = TenantRepository(session)
        self._user_repo = UserRepository(session)

    async def assert_email_unique_globally(
        self,
        email: str,
        *,
        allow_tenant_id: uuid.UUID | None = None,
        allow_user_id: uuid.UUID | None = None,
    ) -> None:
        """
        Bu e-postayı taşıyan başka bir kullanıcı varsa DuplicateRecordError.

        allow_tenant_id + allow_user_id: aynı kullanıcının mevcut e-postası
        (güncellemede değişmeyen veya kendine çakışmayan durum) hariç tutulur.
        """
        normalized = normalize_email(email)
        tenants = await self._tenant_repo.get_all_tenants()

        try:
            for tenant in tenants:
                if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
                    continue
                await self._session.execute(
                    text(f'SET search_path TO "{tenant.schema_name}", public'),
                )
                user = await self._user_repo.get_by_email(normalized)
                if user is None:
                    continue
                if (
                    allow_tenant_id is not None
                    and allow_user_id is not None
                    and tenant.id == allow_tenant_id
                    and user.id == allow_user_id
                ):
                    continue
                raise DuplicateRecordError(_DUPLICATE_EMAIL_MSG)
        finally:
            await self._session.execute(text('SET search_path TO public'))
