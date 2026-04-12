import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.stock_balance import StockBalance
from app.repositories.base import BaseRepository


class StockBalanceRepository(BaseRepository[StockBalance]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(StockBalance, session)

    async def get_by_material_and_warehouse(
        self,
        material_id: uuid.UUID,
        warehouse_id: uuid.UUID,
    ) -> StockBalance | None:
        stmt = select(StockBalance).where(
            StockBalance.material_id == material_id,
            StockBalance.warehouse_id == warehouse_id,
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_material(self, material_id: uuid.UUID) -> list[StockBalance]:
        stmt = select(StockBalance).where(StockBalance.material_id == material_id)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_all(
        self,
        *,
        skip: int = 0,
        limit: int = 500,
        warehouse_id: uuid.UUID | None = None,
        material_id: uuid.UUID | None = None,
    ) -> list[StockBalance]:
        stmt = select(StockBalance)
        if warehouse_id is not None:
            stmt = stmt.where(StockBalance.warehouse_id == warehouse_id)
        if material_id is not None:
            stmt = stmt.where(StockBalance.material_id == material_id)
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
