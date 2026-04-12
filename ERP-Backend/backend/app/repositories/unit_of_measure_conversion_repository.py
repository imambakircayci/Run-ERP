import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.unit_of_measure_conversion import UnitOfMeasureConversion
from app.repositories.base import BaseRepository


class UnitOfMeasureConversionRepository(BaseRepository[UnitOfMeasureConversion]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(UnitOfMeasureConversion, session)

    async def list_all_ordered(self, *, skip: int = 0, limit: int = 500) -> list[UnitOfMeasureConversion]:
        stmt = (
            select(UnitOfMeasureConversion)
            .order_by(UnitOfMeasureConversion.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_filtered(
        self,
        *,
        material_id: uuid.UUID | None = None,
        global_only: bool = False,
        skip: int = 0,
        limit: int = 500,
    ) -> list[UnitOfMeasureConversion]:
        stmt = select(UnitOfMeasureConversion)
        if global_only:
            stmt = stmt.where(UnitOfMeasureConversion.material_id.is_(None))
        elif material_id is not None:
            stmt = stmt.where(UnitOfMeasureConversion.material_id == material_id)
        stmt = stmt.order_by(UnitOfMeasureConversion.created_at.desc()).offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
