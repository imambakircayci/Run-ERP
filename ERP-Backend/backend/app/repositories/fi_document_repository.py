import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.finance.fi_document import FiDocument
from app.repositories.base import BaseRepository


class FiDocumentRepository(BaseRepository[FiDocument]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(FiDocument, session)

    async def get_with_lines(self, doc_id: uuid.UUID) -> FiDocument | None:
        stmt = (
            select(FiDocument)
            .where(FiDocument.id == doc_id)
            .options(
                selectinload(FiDocument.lines),  # type: ignore[attr-defined]
            )
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_status(
        self,
        *,
        status: str | None,
        skip: int = 0,
        limit: int = 100,
    ) -> list[FiDocument]:
        stmt = select(FiDocument).order_by(FiDocument.created_at.desc())
        if status:
            stmt = stmt.where(FiDocument.status == status)
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
