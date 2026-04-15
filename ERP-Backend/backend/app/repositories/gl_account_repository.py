import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.gl_account import GlAccount
from app.repositories.base import BaseRepository


class GlAccountRepository(BaseRepository[GlAccount]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(GlAccount, session)

    async def get_by_code(self, code: str) -> GlAccount | None:
        stmt = select(GlAccount).where(GlAccount.code == code)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_active(self, *, skip: int = 0, limit: int = 500) -> list[GlAccount]:
        stmt = (
            select(GlAccount)
            .where(GlAccount.is_active.is_(True))
            .order_by(GlAccount.code)
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
