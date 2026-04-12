import uuid
from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.models.inventory.unit_of_measure_conversion import UnitOfMeasureConversion
from app.repositories.material_repository import MaterialRepository
from app.repositories.unit_of_measure_conversion_repository import UnitOfMeasureConversionRepository
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.unit_of_measure_conversion import (
    UnitOfMeasureConversionCreate,
    UnitOfMeasureConversionPatch,
)


class UnitOfMeasureConversionService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = UnitOfMeasureConversionRepository(session)
        self._uom_repo = UnitOfMeasureRepository(session)
        self._material_repo = MaterialRepository(session)

    async def create(self, data: UnitOfMeasureConversionCreate) -> UnitOfMeasureConversion:
        await self._ensure_units_exist(data.from_unit_id, data.to_unit_id)
        if data.material_id is not None:
            material = await self._material_repo.get_by_id(data.material_id)
            if not material:
                raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
        entity = UnitOfMeasureConversion(
            material_id=data.material_id,
            from_unit_id=data.from_unit_id,
            to_unit_id=data.to_unit_id,
            numerator=_float(data.numerator),
            denominator=_float(data.denominator),
            is_active=data.is_active,
        )
        try:
            return await self._repo.create(entity)
        except IntegrityError:
            raise DuplicateRecordError("Bu dönüşüm tanımı zaten mevcut.") from None

    async def get(self, conv_id: uuid.UUID) -> UnitOfMeasureConversion | None:
        return await self._repo.get_by_id(conv_id)

    async def list_conversions(
        self,
        *,
        material_id: uuid.UUID | None = None,
        global_only: bool = False,
        skip: int = 0,
        limit: int = 500,
    ) -> list[UnitOfMeasureConversion]:
        if material_id is None and not global_only:
            return await self._repo.list_all_ordered(skip=skip, limit=limit)
        return await self._repo.list_filtered(
            material_id=material_id,
            global_only=global_only,
            skip=skip,
            limit=limit,
        )

    async def patch(
        self,
        conv_id: uuid.UUID,
        data: UnitOfMeasureConversionPatch,
    ) -> UnitOfMeasureConversion | None:
        entity = await self._repo.get_by_id(conv_id)
        if not entity:
            return None
        payload: dict = {}
        if data.numerator is not None:
            payload["numerator"] = _float(data.numerator)
        if data.denominator is not None:
            payload["denominator"] = _float(data.denominator)
        if data.is_active is not None:
            payload["is_active"] = data.is_active
        if not payload:
            return entity
        return await self._repo.update(entity, payload)

    async def _ensure_units_exist(self, from_id: uuid.UUID, to_id: uuid.UUID) -> None:
        f = await self._uom_repo.get_by_id(from_id)
        t = await self._uom_repo.get_by_id(to_id)
        if not f or not t:
            raise ERPException(status_code=400, detail="Geçersiz ölçü birimi.")


def _float(v: Decimal) -> float:
    return float(v)
