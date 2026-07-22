import uuid
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.models.inventory.material_supplier import MaterialSupplier
from app.models.partner import Partner
from app.repositories.material_repository import MaterialRepository
from app.repositories.material_supplier_repository import MaterialSupplierRepository
from app.repositories.partner_repository import PartnerRepository
from app.schemas.material_supplier import MaterialSupplierCreate, MaterialSupplierPatch


class MaterialSupplierService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = MaterialSupplierRepository(session)
        self._material_repo = MaterialRepository(session)
        self._partner_repo = PartnerRepository(session)

    async def list_for_material(self, material_id: uuid.UUID) -> list[MaterialSupplier]:
        return await self._repo.list_for_material(material_id)

    async def _demote_other_preferred(
        self, material_id: uuid.UUID, *, keep_link_id: uuid.UUID | None = None
    ) -> None:
        """Malzeme başına tek birincil tedarikçi kuralı: verilen bağlantı dışındaki tüm
        `is_preferred=True` satırları False yapar (bkz. malzeme QA §6.15)."""
        for other in await self._repo.list_for_material(material_id):
            if other.id == keep_link_id:
                continue
            if other.is_preferred:
                await self._repo.update(other, {"is_preferred": False})

    async def create(
        self,
        material_id: uuid.UUID,
        data: MaterialSupplierCreate,
    ) -> MaterialSupplier:
        mat = await self._material_repo.get_by_id(material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
        partner = await self._partner_repo.get_by_id(data.partner_id)
        if not partner:
            raise ERPException(status_code=404, detail="Partner bulunamadı.")
        if not partner.is_supplier:
            raise ERPException(status_code=400, detail="Seçilen kayıt tedarikçi rolünde değil.")
        if await self._repo.get_pair(material_id, data.partner_id):
            raise DuplicateRecordError("Bu tedarikçi bu malzeme için zaten tanımlı.")

        entity = MaterialSupplier(
            material_id=material_id,
            partner_id=data.partner_id,
            is_preferred=data.is_preferred,
            supplier_material_code=data.supplier_material_code.strip() if data.supplier_material_code else None,
            supplier_lead_time_days=data.supplier_lead_time_days,
            min_order_quantity=data.min_order_quantity,
            supplier_price=data.supplier_price,
            currency=data.currency.strip().upper(),
            note=data.note,
        )
        created = await self._repo.create(entity)
        if created.is_preferred:
            await self._demote_other_preferred(material_id, keep_link_id=created.id)
        return created

    async def patch(
        self,
        link_id: uuid.UUID,
        material_id: uuid.UUID,
        data: MaterialSupplierPatch,
    ) -> MaterialSupplier | None:
        row = await self._repo.get_by_id(link_id)
        if not row or row.material_id != material_id:
            return None
        payload: dict = {}
        if data.is_preferred is not None:
            payload["is_preferred"] = data.is_preferred
        if data.supplier_material_code is not None:
            payload["supplier_material_code"] = (
                data.supplier_material_code.strip() if data.supplier_material_code else None
            )
        if data.supplier_lead_time_days is not None:
            payload["supplier_lead_time_days"] = data.supplier_lead_time_days
        if data.min_order_quantity is not None:
            payload["min_order_quantity"] = data.min_order_quantity
        if data.supplier_price is not None:
            payload["supplier_price"] = data.supplier_price
        if data.currency is not None:
            payload["currency"] = data.currency.strip().upper()
        if data.note is not None:
            payload["note"] = data.note
        if not payload:
            return row
        updated = await self._repo.update(row, payload)
        if payload.get("is_preferred") is True:
            await self._demote_other_preferred(material_id, keep_link_id=updated.id)
        return updated

    async def delete(self, link_id: uuid.UUID, material_id: uuid.UUID) -> bool:
        row = await self._repo.get_by_id(link_id)
        if not row or row.material_id != material_id:
            return False
        await self._repo.delete(row)
        return True
