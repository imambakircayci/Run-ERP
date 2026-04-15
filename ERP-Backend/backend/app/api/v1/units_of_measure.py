import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.permissions import MATERIAL_CREATE, MATERIAL_UPDATE, MATERIAL_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.unit_of_measure import UnitOfMeasureCreate, UnitOfMeasurePatch, UnitOfMeasureResponse
from app.services.unit_of_measure_service import UnitOfMeasureService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_units_of_measure(
    skip: int = 0,
    limit: int = 500,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = UnitOfMeasureService(session)
    rows = await service.list_units(skip=skip, limit=limit)
    return APIResponse(
        data=[UnitOfMeasureResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.get("/{unit_id}", response_model=APIResponse)
async def get_unit_of_measure(
    unit_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = UnitOfMeasureService(session)
    row = await service.get(unit_id)
    if not row:
        raise ERPException(status_code=404, detail="Ölçü birimi bulunamadı.")
    return APIResponse(data=UnitOfMeasureResponse.model_validate(row).model_dump(mode="json"))


@router.post("", response_model=APIResponse)
async def create_unit_of_measure(
    body: UnitOfMeasureCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_CREATE)),
) -> APIResponse:
    service = UnitOfMeasureService(session)
    try:
        row = await service.create(body)
    except DuplicateRecordError:
        raise
    return APIResponse(
        message="Ölçü birimi oluşturuldu.",
        data=UnitOfMeasureResponse.model_validate(row).model_dump(mode="json"),
    )


@router.patch("/{unit_id}", response_model=APIResponse)
async def patch_unit_of_measure(
    unit_id: uuid.UUID,
    body: UnitOfMeasurePatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    service = UnitOfMeasureService(session)
    try:
        row = await service.patch(unit_id, body)
    except DuplicateRecordError:
        raise
    if not row:
        raise ERPException(status_code=404, detail="Ölçü birimi bulunamadı.")
    return APIResponse(
        message="Ölçü birimi güncellendi.",
        data=UnitOfMeasureResponse.model_validate(row).model_dump(mode="json"),
    )
