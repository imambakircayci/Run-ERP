"""Partner adres CRUD."""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.partner_address import PartnerAddress
from app.repositories.partner_address_repository import PartnerAddressRepository
from app.repositories.partner_repository import PartnerRepository
from app.schemas.partner_address import PartnerAddressCreate, PartnerAddressPatch, PartnerAddressResponse


class PartnerAddressService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = PartnerAddressRepository(session)
        self._partners = PartnerRepository(session)

    async def list_addresses(
        self,
        partner_id: uuid.UUID,
        *,
        address_type: str | None = None,
    ) -> list[PartnerAddressResponse]:
        p = await self._partners.get_by_id(partner_id)
        if not p:
            raise ERPException(status_code=404, detail="Partner bulunamadı.")
        rows = await self._repo.list_for_partner(partner_id, address_type=address_type)
        return [PartnerAddressResponse.model_validate(x) for x in rows]

    async def create(self, partner_id: uuid.UUID, data: PartnerAddressCreate) -> PartnerAddressResponse:
        p = await self._partners.get_by_id(partner_id)
        if not p:
            raise ERPException(status_code=404, detail="Partner bulunamadı.")
        at = data.address_type.strip().upper()[:20]
        row = PartnerAddress(
            partner_id=partner_id,
            address_type=at,
            label=data.label.strip(),
            address_line1=data.address_line1.strip(),
            address_line2=data.address_line2.strip() if data.address_line2 else None,
            district=data.district.strip(),
            city=data.city.strip(),
            postal_code=data.postal_code.strip() if data.postal_code else None,
            country=data.country.strip().upper()[:2],
            phone=data.phone.strip() if data.phone else None,
            contact_name=data.contact_name.strip() if data.contact_name else None,
            is_default_delivery=data.is_default_delivery,
            is_active=data.is_active,
        )
        self._session.add(row)
        await self._session.flush()
        return PartnerAddressResponse.model_validate(row)

    async def patch(self, partner_id: uuid.UUID, addr_id: uuid.UUID, data: PartnerAddressPatch) -> PartnerAddressResponse:
        row = await self._repo.get(partner_id, addr_id)
        if not row:
            raise ERPException(status_code=404, detail="Adres bulunamadı.")
        if data.address_type is not None:
            row.address_type = data.address_type.strip().upper()[:20]
        if data.label is not None:
            row.label = data.label.strip()
        if data.address_line1 is not None:
            row.address_line1 = data.address_line1.strip()
        if data.address_line2 is not None:
            row.address_line2 = data.address_line2.strip() if data.address_line2 else None
        if data.district is not None:
            row.district = data.district.strip()
        if data.city is not None:
            row.city = data.city.strip()
        if data.postal_code is not None:
            row.postal_code = data.postal_code.strip() if data.postal_code else None
        if data.country is not None:
            row.country = data.country.strip().upper()[:2]
        if data.phone is not None:
            row.phone = data.phone.strip() if data.phone else None
        if data.contact_name is not None:
            row.contact_name = data.contact_name.strip() if data.contact_name else None
        if data.is_default_delivery is not None:
            row.is_default_delivery = data.is_default_delivery
        if data.is_active is not None:
            row.is_active = data.is_active
        await self._session.flush()
        await self._session.refresh(row)
        return PartnerAddressResponse.model_validate(row)

    async def delete(self, partner_id: uuid.UUID, addr_id: uuid.UUID) -> None:
        row = await self._repo.get(partner_id, addr_id)
        if not row:
            raise ERPException(status_code=404, detail="Adres bulunamadı.")
        await self._session.delete(row)
        await self._session.flush()
