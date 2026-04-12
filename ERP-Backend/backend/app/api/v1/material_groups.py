import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.permissions import MATERIAL_CREATE, MATERIAL_UPDATE, MATERIAL_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.material_group import MaterialGroupCreate, MaterialGroupPatch, MaterialGroupResponse
from app.services.material_group_service import MaterialGroupService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_material_groups(
    skip: int = 0,
    limit: int = 200,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = MaterialGroupService(session)
    rows = await service.list_groups(skip=skip, limit=limit)
    return APIResponse(
        data=[MaterialGroupResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.get("/{group_id}", response_model=APIResponse)
async def get_material_group(
    group_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = MaterialGroupService(session)
    row = await service.get(group_id)
    if not row:
        raise ERPException(status_code=404, detail="Malzeme grubu bulunamadı.")
    return APIResponse(data=MaterialGroupResponse.model_validate(row).model_dump(mode="json"))


@router.post("", response_model=APIResponse)
async def create_material_group(
    body: MaterialGroupCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_CREATE)),
) -> APIResponse:
    service = MaterialGroupService(session)
    try:
        row = await service.create(body)
    except DuplicateRecordError:
        raise
    return APIResponse(
        message="Malzeme grubu oluşturuldu.",
        data=MaterialGroupResponse.model_validate(row).model_dump(mode="json"),
    )


@router.patch("/{group_id}", response_model=APIResponse)
async def patch_material_group(
    group_id: uuid.UUID,
    body: MaterialGroupPatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    service = MaterialGroupService(session)
    try:
        row = await service.patch(group_id, body)
    except DuplicateRecordError:
        raise
    if not row:
        raise ERPException(status_code=404, detail="Malzeme grubu bulunamadı.")
    return APIResponse(
        message="Malzeme grubu güncellendi.",
        data=MaterialGroupResponse.model_validate(row).model_dump(mode="json"),
    )
