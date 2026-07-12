from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ebelge_settings import EBelgeSettings
from app.repositories.base import BaseRepository


class EBelgeSettingsRepository(BaseRepository[EBelgeSettings]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(EBelgeSettings, session)

    async def get_singleton(self) -> EBelgeSettings | None:
        stmt = select(EBelgeSettings).limit(1)
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()
