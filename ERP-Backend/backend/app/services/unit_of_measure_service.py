import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.system_uoms import SYSTEM_UOM_CODES
from app.models.inventory.unit_of_measure import UnitOfMeasure
from app.repositories.unit_of_measure_repository import UnitOfMeasureRepository
from app.schemas.unit_of_measure import UnitOfMeasureCreate, UnitOfMeasurePatch


class UnitOfMeasureService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = UnitOfMeasureRepository(session)

    async def create(self, data: UnitOfMeasureCreate) -> UnitOfMeasure:
        code = data.code.strip().upper()
        if code in SYSTEM_UOM_CODES:
            raise ERPException(
                status_code=400,
                detail="Bu kod sistem ölçü birimleri için ayrılmıştır; yeni kayıt oluşturulamaz.",
                error_code="SYSTEM_UOM_RESERVED_CODE",
            )
        if await self._repo.get_by_code(code):
            raise DuplicateRecordError("Bu birim kodu zaten tanımlı.")
        entity = UnitOfMeasure(
            code=code,
            name=data.name.strip(),
            international_code=data.international_code.strip() if data.international_code else None,
            is_active=data.is_active,
            is_system=False,
        )
        return await self._repo.create(entity)

    async def get(self, unit_id: uuid.UUID) -> UnitOfMeasure | None:
        return await self._repo.get_by_id(unit_id)

    async def list_units(self, *, skip: int = 0, limit: int = 500) -> list[UnitOfMeasure]:
        return await self._repo.list_ordered(skip=skip, limit=limit)

    async def patch(self, unit_id: uuid.UUID, data: UnitOfMeasurePatch) -> UnitOfMeasure | None:
        entity = await self._repo.get_by_id(unit_id)
        if not entity:
            return None
        if entity.is_system:
            raise ERPException(
                status_code=403,
                detail="Sistem ölçü birimleri değiştirilemez.",
                error_code="SYSTEM_UOM_READ_ONLY",
            )
        payload: dict = {}
        if data.name is not None:
            payload["name"] = data.name.strip()
        if data.international_code is not None:
            payload["international_code"] = (
                data.international_code.strip() if data.international_code else None
            )
        if data.is_active is not None:
            payload["is_active"] = data.is_active
        if not payload:
            return entity
        return await self._repo.update(entity, payload)
