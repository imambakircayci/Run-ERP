import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.material_supplier import MaterialSupplier
from app.repositories.base import BaseRepository


class MaterialSupplierRepository(BaseRepository[MaterialSupplier]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(MaterialSupplier, session)

    async def list_for_material(self, material_id: uuid.UUID) -> list[MaterialSupplier]:
        stmt = (
            select(MaterialSupplier)
            .where(MaterialSupplier.material_id == material_id)
            .order_by(MaterialSupplier.is_preferred.desc(), MaterialSupplier.created_at.asc())
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_pair(self, material_id: uuid.UUID, partner_id: uuid.UUID) -> MaterialSupplier | None:
        stmt = select(MaterialSupplier).where(
            MaterialSupplier.material_id == material_id,
            MaterialSupplier.partner_id == partner_id,
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()
