from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.material_group import MaterialGroup
from app.repositories.base import BaseRepository


class MaterialGroupRepository(BaseRepository[MaterialGroup]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(MaterialGroup, session)

    async def get_by_code(self, code: str) -> MaterialGroup | None:
        stmt = select(MaterialGroup).where(MaterialGroup.code == code)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_ordered(self, *, skip: int = 0, limit: int = 200) -> list[MaterialGroup]:
        stmt = (
            select(MaterialGroup)
            .order_by(MaterialGroup.code.asc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
