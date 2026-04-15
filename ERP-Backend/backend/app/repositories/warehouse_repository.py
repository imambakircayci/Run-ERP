import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.warehouse import Warehouse
from app.repositories.base import BaseRepository


class WarehouseRepository(BaseRepository[Warehouse]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(Warehouse, session)

    async def get_default(self) -> Warehouse | None:
        stmt = (
            select(Warehouse)
            .where(Warehouse.is_default.is_(True), Warehouse.is_active.is_(True))
            .order_by(Warehouse.sort_order, Warehouse.code)
            .limit(1)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_all(self, *, active_only: bool = False) -> list[Warehouse]:
        stmt = select(Warehouse).order_by(Warehouse.sort_order, Warehouse.code)
        if active_only:
            stmt = stmt.where(Warehouse.is_active.is_(True))
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_code(self, code: str) -> Warehouse | None:
        stmt = select(Warehouse).where(Warehouse.code == code.strip().upper())
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()
