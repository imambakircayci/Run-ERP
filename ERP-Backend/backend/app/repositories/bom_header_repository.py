import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.bom_header import BomHeader
from app.repositories.base import BaseRepository


class BomHeaderRepository(BaseRepository[BomHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(BomHeader, session)

    async def get_by_code(self, bom_code: str) -> BomHeader | None:
        stmt = select(BomHeader).where(BomHeader.bom_code == bom_code.strip())
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_ordered(self, *, skip: int = 0, limit: int = 200) -> list[BomHeader]:
        stmt = (
            select(BomHeader)
            .order_by(BomHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_by_material(self, material_id: uuid.UUID) -> list[BomHeader]:
        stmt = (
            select(BomHeader)
            .where(BomHeader.material_id == material_id)
            .order_by(BomHeader.version.desc(), BomHeader.created_at.desc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_active_for_material(self, material_id: uuid.UUID) -> BomHeader | None:
        stmt = (
            select(BomHeader)
            .where(
                BomHeader.material_id == material_id,
                BomHeader.status == "ACTIVE",
                BomHeader.is_active.is_(True),
            )
            .order_by(BomHeader.version.desc())
            .limit(1)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def deactivate_others_for_material(self, material_id: uuid.UUID, keep_id: uuid.UUID) -> None:
        stmt = select(BomHeader).where(
            BomHeader.material_id == material_id,
            BomHeader.id != keep_id,
            BomHeader.status == "ACTIVE",
        )
        result = await self._session.execute(stmt)
        for row in result.scalars().all():
            row.status = "PASSIVE"
            row.is_active = False
        await self._session.flush()
