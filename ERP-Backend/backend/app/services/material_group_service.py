import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateRecordError, ERPException
from app.models.inventory.material_group import MaterialGroup
from app.repositories.material_group_repository import MaterialGroupRepository
from app.schemas.material_group import MaterialGroupCreate, MaterialGroupPatch


class MaterialGroupService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = MaterialGroupRepository(session)

    async def create(self, data: MaterialGroupCreate) -> MaterialGroup:
        code = data.code.strip()
        if await self._repo.get_by_code(code):
            raise DuplicateRecordError("Bu malzeme grubu kodu zaten kullanılıyor.")
        if data.parent_id is not None:
            parent = await self._repo.get_by_id(data.parent_id)
            if not parent:
                raise ERPException(status_code=400, detail="Üst grup bulunamadı.")
        entity = MaterialGroup(
            code=code,
            name=data.name.strip(),
            parent_id=data.parent_id,
            is_active=data.is_active,
        )
        return await self._repo.create(entity)

    async def get(self, group_id: uuid.UUID) -> MaterialGroup | None:
        return await self._repo.get_by_id(group_id)

    async def list_groups(self, *, skip: int = 0, limit: int = 200) -> list[MaterialGroup]:
        return await self._repo.list_ordered(skip=skip, limit=limit)

    async def patch(self, group_id: uuid.UUID, data: MaterialGroupPatch) -> MaterialGroup | None:
        entity = await self._repo.get_by_id(group_id)
        if not entity:
            return None
        if data.parent_id is not None:
            if data.parent_id == group_id:
                raise ERPException(status_code=400, detail="Grup kendi üst grubu olamaz.")
            parent = await self._repo.get_by_id(data.parent_id)
            if not parent:
                raise ERPException(status_code=400, detail="Üst grup bulunamadı.")
        payload: dict = {}
        if data.name is not None:
            payload["name"] = data.name.strip()
        if data.parent_id is not None:
            payload["parent_id"] = data.parent_id
        if data.is_active is not None:
            payload["is_active"] = data.is_active
        if not payload:
            return entity
        return await self._repo.update(entity, payload)
