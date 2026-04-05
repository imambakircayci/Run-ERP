import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.partner import Partner
from app.repositories.base import BaseRepository


class PartnerRepository(BaseRepository[Partner]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(Partner, session)

    async def get_by_code(self, code: str) -> Partner | None:
        stmt = select(Partner).where(Partner.code == code)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_tax_id(self, tax_id: str) -> Partner | None:
        stmt = select(Partner).where(Partner.tax_id == tax_id)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_ordered(
        self,
        *,
        skip: int = 0,
        limit: int = 200,
        status: str | None = None,
    ) -> list[Partner]:
        stmt = select(Partner).order_by(Partner.created_at.desc())
        if status:
            stmt = stmt.where(Partner.status == status.upper())
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_codes_starting_with(self, prefix: str) -> list[str]:
        stmt = select(Partner.code).where(Partner.code.like(f"{prefix}%"))
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
