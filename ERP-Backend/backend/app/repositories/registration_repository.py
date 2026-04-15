import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.registration import RegistrationRequest
from app.repositories.base import BaseRepository


class RegistrationRepository(BaseRepository[RegistrationRequest]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(RegistrationRequest, session)

    async def get_by_email(self, email: str) -> RegistrationRequest | None:
        stmt = select(RegistrationRequest).where(
            RegistrationRequest.contact_email == email,
            RegistrationRequest.status == "pending",
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_all_ordered(self) -> list[RegistrationRequest]:
        stmt = (
            select(RegistrationRequest)
            .order_by(RegistrationRequest.created_at.desc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_tenant_id(self, tenant_id: uuid.UUID) -> RegistrationRequest | None:
        stmt = (
            select(RegistrationRequest)
            .where(RegistrationRequest.tenant_id == tenant_id)
            .limit(1)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()
