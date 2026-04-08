import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.material_master import MaterialMaster
from app.repositories.base import BaseRepository


class MaterialRepository(BaseRepository[MaterialMaster]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(MaterialMaster, session)

    async def get_by_material_number(self, material_number: str) -> MaterialMaster | None:
        stmt = select(MaterialMaster).where(MaterialMaster.material_number == material_number)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_ordered(
        self,
        *,
        skip: int = 0,
        limit: int = 200,
        bundle_type: str | None = None,
        bundles_only: bool = False,
    ) -> list[MaterialMaster]:
        stmt = select(MaterialMaster)
        if bundle_type is not None:
            stmt = stmt.where(MaterialMaster.bundle_type == bundle_type)
        elif bundles_only:
            stmt = stmt.where(MaterialMaster.bundle_type.is_not(None))
        stmt = stmt.order_by(MaterialMaster.created_at.desc()).offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_material_numbers(self) -> list[str]:
        stmt = select(MaterialMaster.material_number)
        result = await self._session.execute(stmt)
        return [row[0] for row in result.all()]
