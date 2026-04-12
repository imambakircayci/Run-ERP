import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_receipt_line import PurchaseReceiptLine
from app.repositories.base import BaseRepository


class PurchaseReceiptRepository(BaseRepository[PurchaseReceiptHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseReceiptHeader, session)

    async def get_with_lines(self, header_id: uuid.UUID) -> PurchaseReceiptHeader | None:
        stmt = (
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .where(PurchaseReceiptHeader.id == header_id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_recent(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
    ) -> list[PurchaseReceiptHeader]:
        stmt = (
            select(PurchaseReceiptHeader)
            .options(selectinload(PurchaseReceiptHeader.lines))
            .order_by(PurchaseReceiptHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().unique().all())


class PurchaseReceiptLineRepository(BaseRepository[PurchaseReceiptLine]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PurchaseReceiptLine, session)
