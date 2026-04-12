import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.repositories.base import BaseRepository


class PurchaseOrderRepository(BaseRepository[PurchaseOrderHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseOrderHeader, session)

    async def get_with_lines(self, header_id: uuid.UUID) -> PurchaseOrderHeader | None:
        stmt = (
            select(PurchaseOrderHeader)
            .options(selectinload(PurchaseOrderHeader.lines))
            .where(PurchaseOrderHeader.id == header_id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
    ) -> list[PurchaseOrderHeader]:
        stmt = (
            select(PurchaseOrderHeader)
            .options(selectinload(PurchaseOrderHeader.lines))
            .order_by(PurchaseOrderHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())


class PurchaseOrderLineRepository(BaseRepository[PurchaseOrderLine]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseOrderLine, session)
