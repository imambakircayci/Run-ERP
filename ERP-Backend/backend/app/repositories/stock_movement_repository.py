import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.stock_movement import StockMovement
from app.repositories.base import BaseRepository


class StockMovementRepository(BaseRepository[StockMovement]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(StockMovement, session)

    async def list_filtered(
        self,
        *,
        material_id: uuid.UUID | None = None,
        warehouse_id: uuid.UUID | None = None,
        movement_type: str | None = None,
        skip: int = 0,
        limit: int = 200,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> list[StockMovement]:
        stmt = select(StockMovement).order_by(StockMovement.movement_date.desc())
        if material_id is not None:
            stmt = stmt.where(StockMovement.material_id == material_id)
        if warehouse_id is not None:
            stmt = stmt.where(StockMovement.warehouse_id == warehouse_id)
        if movement_type is not None:
            stmt = stmt.where(StockMovement.movement_type == movement_type.strip())
        if date_from is not None:
            stmt = stmt.where(StockMovement.movement_date >= date_from)
        if date_to is not None:
            stmt = stmt.where(StockMovement.movement_date <= date_to)
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def find_102_reversing(self, original_101_id: uuid.UUID) -> StockMovement | None:
        """Bu 101 hareketi tersine çevrilmiş mi (reversed_movement_id eşleşen tek 102)."""
        stmt = select(StockMovement).where(
            StockMovement.movement_type == "102",
            StockMovement.reversed_movement_id == original_101_id,
        )
        result = await self._session.execute(stmt)
        return result.scalars().first()