import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.repositories.base import BaseRepository


class SalesStockReservationRepository(BaseRepository[SalesStockReservation]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(SalesStockReservation, session)

    async def list_by_order(self, sales_order_id: uuid.UUID) -> list[SalesStockReservation]:
        stmt = select(SalesStockReservation).where(SalesStockReservation.sales_order_id == sales_order_id)
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def list_by_order_line(self, sales_order_line_id: uuid.UUID) -> list[SalesStockReservation]:
        stmt = select(SalesStockReservation).where(
            SalesStockReservation.sales_order_line_id == sales_order_line_id,
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())
