import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.models.registration import RegistrationRequest
from app.repositories.registration_repository import RegistrationRepository
from app.schemas.registration import RegistrationCreate, RegistrationStatusUpdate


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
            status="pending",
        )
        return await self._repo.create(registration)

    async def update_status(
        self, registration_id: uuid.UUID, data: RegistrationStatusUpdate,
    ) -> RegistrationRequest:
        registration = await self._repo.get_by_id(registration_id)
        if not registration:
            raise ERPException(status_code=404, detail="Başvuru bulunamadı.")
        if registration.status != "pending":
            raise ERPException(status_code=400, detail="Bu başvuru zaten işlenmiş.")

        update_data: dict[str, str | None] = {"status": data.status}
        if data.admin_notes is not None:
            update_data["admin_notes"] = data.admin_notes

        return await self._repo.update(registration, update_data)

    async def list_registrations(self) -> list[RegistrationRequest]:
        return await self._repo.get_all_ordered()
