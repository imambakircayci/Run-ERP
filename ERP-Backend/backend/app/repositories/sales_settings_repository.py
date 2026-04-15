import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.sales_settings import SalesSettings
from app.repositories.base import BaseRepository


class SalesSettingsRepository(BaseRepository[SalesSettings]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(SalesSettings, session)

    async def get_singleton(self) -> SalesSettings | None:
        stmt = select(SalesSettings).limit(1)
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()
