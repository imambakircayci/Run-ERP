from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.system_job import SystemJob
from app.repositories.base import BaseRepository


class SystemJobRepository(BaseRepository[SystemJob]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(SystemJob, session)

    async def get_all(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
    ) -> Sequence[SystemJob]:
        """En yeni kayıtlar ilk sırada olacak şekilde sıralar."""
        stmt = (
            select(SystemJob)
            .order_by(SystemJob.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return result.scalars().all()

    async def get_multi_by_status(
        self,
        *,
        status: str,
        skip: int = 0,
        limit: int = 100,
    ) -> Sequence[SystemJob]:
        stmt = (
            select(SystemJob)
            .where(SystemJob.status == status)
            .order_by(SystemJob.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return result.scalars().all()

