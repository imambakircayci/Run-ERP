import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.unit_of_measure import UnitOfMeasure
from app.repositories.base import BaseRepository


class UnitOfMeasureRepository(BaseRepository[UnitOfMeasure]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(UnitOfMeasure, session)

    async def get_by_code(self, code: str) -> UnitOfMeasure | None:
        stmt = select(UnitOfMeasure).where(UnitOfMeasure.code == code)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_ordered(self, *, skip: int = 0, limit: int = 500) -> list[UnitOfMeasure]:
        stmt = (
            select(UnitOfMeasure)
            .order_by(UnitOfMeasure.code.asc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
