import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
from app.core.exceptions import ERPException
from app.models.registration_consent import RegistrationConsent
from app.schemas.registration import CONSENT_DOCUMENT_VERSION, SignupRequest
from app.schemas.tenant import TenantCreate
from app.services.global_user_email_service import GlobalUserEmailService
from app.services.tenant_service import TenantService


class RegistrationService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def signup(
        self,
        data: SignupRequest,
        *,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ):
        """Tenant + ilk kullanıcı; şifre kayıt formunda verilir, e-posta gönderilmez.

        Kayıt sırasında verilen KVKK/sözleşme onayları; tarih, IP ve metin
        sürümüyle birlikte denetlenebilir biçimde kaydedilir. Onay kaydı tenant
        oluşturma ile aynı işlemde yazılır; biri başarısız olursa tümü geri alınır.
        """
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
        )

        if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
            raise ERPException(status_code=500, detail="Geçersiz tenant şeması.")

        self._record_consents(
            tenant_id=tenant.id,
            email=email_norm,
            data=data,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        return tenant

    def _record_consents(
        self,
        *,
        tenant_id: uuid.UUID,
        email: str,
        data: SignupRequest,
        ip_address: str | None,
        user_agent: str | None,
    ) -> None:
        """Her onay türü için ayrı bir denetim kaydı oluşturur.

        Pazarlama izni verilmese bile kayıt tutulur (granted=False); ilgili
        kişiye seçeneğin sunulduğunu ve tercihini ispatlar.
        """
        ua = (user_agent or "")[:1000] or None
        consents: list[tuple[str, bool]] = [
            ("terms", True),
            ("kvkk_notice", True),
            ("marketing", bool(data.accepted_marketing)),
        ]
        for consent_type, granted in consents:
            self._session.add(
                RegistrationConsent(
                    tenant_id=tenant_id,
                    contact_email=email,
                    consent_type=consent_type,
                    granted=granted,
                    document_version=CONSENT_DOCUMENT_VERSION,
                    ip_address=ip_address,
                    user_agent=ua,
                ),
            )
