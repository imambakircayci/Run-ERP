from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import normalize_email
from app.models.user import User
from app.repositories.base import BaseRepository


class UserRepository(BaseRepository[User]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(User, session)

    async def get_by_email(self, email: str) -> User | None:
        normalized = normalize_email(email)
        stmt = select(User).where(func.lower(User.email) == normalized)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()
