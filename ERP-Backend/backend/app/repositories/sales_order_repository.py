import uuid

from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.sales_order_header import SalesOrderHeader
from app.repositories.base import BaseRepository


class SalesOrderRepository(BaseRepository[SalesOrderHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(SalesOrderHeader, session)

    async def get_with_lines(self, header_id: uuid.UUID) -> SalesOrderHeader | None:
        stmt = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == header_id)
            .options(
                selectinload(SalesOrderHeader.lines),
                selectinload(SalesOrderHeader.reservations),
            )
        )
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()

    async def list_recent(self, *, skip: int = 0, limit: int = 100) -> list[SalesOrderHeader]:
        stmt = (
            select(SalesOrderHeader)
            .order_by(SalesOrderHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
            .options(selectinload(SalesOrderHeader.lines))
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())
