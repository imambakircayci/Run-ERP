from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.gl_account_mapping import GlAccountMapping
from app.repositories.base import BaseRepository


class GlAccountMappingRepository(BaseRepository[GlAccountMapping]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(GlAccountMapping, session)

    async def list_all(self, *, skip: int = 0, limit: int = 200) -> list[GlAccountMapping]:
        stmt = (
            select(GlAccountMapping)
            .order_by(GlAccountMapping.mapping_type, GlAccountMapping.priority.desc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def create_mapping(self, row: GlAccountMapping) -> GlAccountMapping:
        return await self.create(row)
