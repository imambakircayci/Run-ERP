from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ebelge_integrator import EBelgeIntegrator
from app.repositories.base import BaseRepository


class EBelgeIntegratorRepository(BaseRepository[EBelgeIntegrator]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(EBelgeIntegrator, session)

    async def list_all(self) -> list[EBelgeIntegrator]:
        stmt = select(EBelgeIntegrator).order_by(EBelgeIntegrator.name)
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def get(self, integrator_id: uuid.UUID) -> EBelgeIntegrator | None:
        return await self._session.get(EBelgeIntegrator, integrator_id)
