from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
from app.core.exceptions import ERPException
from app.schemas.registration import SignupRequest
from app.schemas.tenant import TenantCreate
from app.services.global_user_email_service import GlobalUserEmailService
from app.services.tenant_service import TenantService


class RegistrationService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def signup(self, data: SignupRequest):
        """Tenant + ilk kullanıcı; şifre kayıt formunda verilir, e-posta gönderilmez."""
        email_norm = normalize_email(str(data.contact_email))
        await GlobalUserEmailService(self._session).assert_email_unique_globally(email_norm)

        tenant_service = TenantService(self._session)
        tenant = await tenant_service.create_tenant(
            TenantCreate(
                name=data.company_name,
                admin_email=email_norm,
                admin_password=data.password,
                admin_full_name=data.contact_name,
            ),
            must_change_password=False,
            admin_email_verified=True,
            admin_is_superuser=False,
            admin_permissions=[],
        )

        if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
            raise ERPException(status_code=500, detail="Geçersiz tenant şeması.")

        return tenant
