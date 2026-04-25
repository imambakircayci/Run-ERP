"""Malzeme alternatif / müşteri kodu / fiyat geçmişi işlemleri."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.inventory.material_alternative import MaterialAlternative
from app.models.inventory.material_customer import MaterialCustomer
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.material_price_history import MaterialPriceHistory
from app.models.partner import Partner
from app.schemas.material_alternative import MaterialAlternativeCreate
from app.schemas.material_customer import MaterialCustomerCreate
from app.schemas.material_price_history import MaterialPriceHistoryCreate


class MaterialRelationService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _require_material(self, material_id: uuid.UUID) -> MaterialMaster:
        mat = await self._session.get(MaterialMaster, material_id)
        if not mat:
            raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
        return mat

    async def list_alternatives(self, material_id: uuid.UUID) -> list[MaterialAlternative]:
        await self._require_material(material_id)
        stmt = (
            select(MaterialAlternative)
            .where(MaterialAlternative.material_id == material_id)
            .order_by(MaterialAlternative.priority.asc(), MaterialAlternative.created_at.asc())
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def add_alternative(
        self,
        material_id: uuid.UUID,
        body: MaterialAlternativeCreate,
    ) -> MaterialAlternative:
        await self._require_material(material_id)
        if body.alternative_material_id == material_id:
            raise ERPException(status_code=400, detail="Alternatif malzeme ana malzeme ile aynı olamaz.")
        alt_mat = await self._session.get(MaterialMaster, body.alternative_material_id)
        if not alt_mat:
            raise ERPException(status_code=400, detail="Alternatif malzeme bulunamadı.")
        row = MaterialAlternative(
            material_id=material_id,
            alternative_material_id=body.alternative_material_id,
            priority=body.priority,
            substitution_mode=body.substitution_mode,
            notes=body.notes,
        )
        self._session.add(row)
        try:
            await self._session.flush()
        except Exception as exc:  # noqa: BLE001
            raise ERPException(status_code=400, detail="Alternatif eklenemedi (benzersizlik / FK).") from exc
        await self._session.refresh(row)
        return row

    async def delete_alternative(
        self,
        material_id: uuid.UUID,
        alternative_id: uuid.UUID,
    ) -> None:
        await self._require_material(material_id)
        row = await self._session.get(MaterialAlternative, alternative_id)
        if not row or row.material_id != material_id:
            raise ERPException(status_code=404, detail="Alternatif kayıt bulunamadı.")
        await self._session.delete(row)
        await self._session.flush()

    async def list_customers(self, material_id: uuid.UUID) -> list[MaterialCustomer]:
        await self._require_material(material_id)
        stmt = select(MaterialCustomer).where(MaterialCustomer.material_id == material_id).order_by(
            MaterialCustomer.created_at.asc(),
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def add_customer(self, material_id: uuid.UUID, body: MaterialCustomerCreate) -> MaterialCustomer:
        await self._require_material(material_id)
        partner = await self._session.get(Partner, body.partner_id)
        if not partner:
            raise ERPException(status_code=400, detail="İş ortağı bulunamadı.")
        row = MaterialCustomer(
            material_id=material_id,
            partner_id=body.partner_id,
            customer_material_code=body.customer_material_code.strip(),
            customer_material_name=body.customer_material_name.strip() if body.customer_material_name else None,
            notes=body.notes,
        )
        self._session.add(row)
        try:
            await self._session.flush()
        except Exception as exc:  # noqa: BLE001
            raise ERPException(status_code=400, detail="Müşteri kodu eklenemedi (benzersizlik).") from exc
        await self._session.refresh(row)
        return row

    async def list_price_history(self, material_id: uuid.UUID) -> list[MaterialPriceHistory]:
        await self._require_material(material_id)
        stmt = (
            select(MaterialPriceHistory)
            .where(MaterialPriceHistory.material_id == material_id)
            .order_by(MaterialPriceHistory.effective_date.desc(), MaterialPriceHistory.created_at.desc())
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def add_price_history(
        self,
        material_id: uuid.UUID,
        body: MaterialPriceHistoryCreate,
        *,
        user_id: uuid.UUID | None,
    ) -> MaterialPriceHistory:
        await self._require_material(material_id)
        row = MaterialPriceHistory(
            material_id=material_id,
            effective_date=body.effective_date,
            unit_price=body.unit_price,
            currency=body.currency.strip().upper(),
            source=body.source.strip().upper() if body.source else "MANUAL",
            reference_id=body.reference_id,
            notes=body.notes,
            entry_kind=(body.entry_kind or "manual_form").strip()[:40],
            partner_id=body.partner_id,
            quantity=body.quantity,
            moving_average_unit_price=body.moving_average_unit_price,
            created_by=user_id,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row
