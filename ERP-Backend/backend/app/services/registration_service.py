import uuid
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.permissions import DASHBOARD_VIEW, USERS_CREATE, USERS_STATUS, USERS_UPDATE, USERS_VIEW
from app.core.security import generate_secure_password
from app.models.registration import RegistrationRequest
from app.models.tenant import Tenant
from app.repositories.registration_repository import RegistrationRepository
from app.schemas.registration import RegistrationCreate, RegistrationStatusUpdate
from app.schemas.tenant import TenantCreate
from app.services.tenant_license_service import TenantLicenseService
from app.services.tenant_service import TenantService


@dataclass
class ApprovalResult:
    registration: RegistrationRequest
    tenant: Tenant | None = None
    generated_password: str | None = None


class RegistrationService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = RegistrationRepository(session)

    async def create_registration(self, data: RegistrationCreate) -> RegistrationRequest:
        existing = await self._repo.get_by_email(data.contact_email)
        if existing:
            raise DuplicateRecordError(
                "Bu e-posta adresiyle zaten bekleyen bir başvuru var."
            )

        registration = RegistrationRequest(
            company_name=data.company_name,
            contact_name=data.contact_name,
            contact_email=data.contact_email,
            contact_phone=data.contact_phone,
            requested_user_count=data.requested_user_count,
            status="pending",
        )
        registration = await self._repo.create(registration)
        await TenantLicenseService(self._session).save_registration_selection(
            registration_id=registration.id,
            quote_request=data.package_selection,
        )
        return registration

    async def update_status(
        self, registration_id: uuid.UUID, data: RegistrationStatusUpdate,
    ) -> ApprovalResult:
        registration = await self._repo.get_by_id(registration_id)
        if not registration:
            raise ERPException(status_code=404, detail="Başvuru bulunamadı.")
        if registration.status != "pending":
            raise ERPException(status_code=400, detail="Bu başvuru zaten işlenmiş.")

        update_data: dict[str, str | None] = {"status": data.status}
        if data.admin_notes is not None:
            update_data["admin_notes"] = data.admin_notes

        registration = await self._repo.update(registration, update_data)

        if data.status != "approved":
            return ApprovalResult(registration=registration)

        selection = await TenantLicenseService(self._session).get_registration_quote(registration.id)
        if not selection:
            raise ERPException(status_code=400, detail="Onay için paket seçimi bulunamadı.")

        plain_password = generate_secure_password()

        tenant_service = TenantService(self._session)
        tenant_data = TenantCreate(
            name=registration.company_name,
            admin_email=registration.contact_email,
            admin_password=plain_password,
            admin_full_name=registration.contact_name,
        )
        tenant = await tenant_service.create_tenant(
            tenant_data,
            must_change_password=True,
            admin_is_superuser=False,
            admin_permissions=[
                DASHBOARD_VIEW,
                USERS_VIEW,
                USERS_CREATE,
                USERS_UPDATE,
                USERS_STATUS,
            ],
        )

        registration = await self._repo.update(
            registration, {"tenant_id": tenant.id},
        )

        return ApprovalResult(
            registration=registration,
            tenant=tenant,
            generated_password=plain_password,
        )

    async def list_registrations(self) -> list[RegistrationRequest]:
        return await self._repo.get_all_ordered()
