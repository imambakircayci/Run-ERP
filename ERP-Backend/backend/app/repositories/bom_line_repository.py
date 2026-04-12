import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.bom_line import BomLine
from app.repositories.base import BaseRepository


class BomLineRepository(BaseRepository[BomLine]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(BomLine, session)

    async def list_by_bom(self, bom_header_id: uuid.UUID) -> list[BomLine]:
        stmt = (
            select(BomLine)
            .where(BomLine.bom_header_id == bom_header_id)
            .order_by(BomLine.line_number.asc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def delete_all_for_bom(self, bom_header_id: uuid.UUID) -> None:
        await self._session.execute(delete(BomLine).where(BomLine.bom_header_id == bom_header_id))
        await self._session.flush()
