import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.bom_revision_log import BomRevisionLog
from app.repositories.base import BaseRepository


class BomRevisionLogRepository(BaseRepository[BomRevisionLog]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(BomRevisionLog, session)

    async def list_by_bom(self, bom_header_id: uuid.UUID) -> list[BomRevisionLog]:
        stmt = (
            select(BomRevisionLog)
            .where(BomRevisionLog.bom_header_id == bom_header_id)
            .order_by(BomRevisionLog.created_at.desc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
