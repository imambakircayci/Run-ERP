import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.partner_address import PartnerAddress
from app.repositories.base import BaseRepository


class PartnerAddressRepository(BaseRepository[PartnerAddress]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(PartnerAddress, session)

    async def list_for_partner(
        self,
        partner_id: uuid.UUID,
        *,
        address_type: str | None = None,
    ) -> list[PartnerAddress]:
        stmt = select(PartnerAddress).where(PartnerAddress.partner_id == partner_id, PartnerAddress.is_active.is_(True))
        if address_type and address_type.strip():
            stmt = stmt.where(PartnerAddress.address_type == address_type.strip().upper())
        stmt = stmt.order_by(PartnerAddress.is_default_delivery.desc(), PartnerAddress.label)
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def get(self, partner_id: uuid.UUID, addr_id: uuid.UUID) -> PartnerAddress | None:
        stmt = select(PartnerAddress).where(
            PartnerAddress.id == addr_id,
            PartnerAddress.partner_id == partner_id,
        )
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()
