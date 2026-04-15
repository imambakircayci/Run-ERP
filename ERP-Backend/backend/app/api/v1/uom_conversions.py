import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.permissions import MATERIAL_CREATE, MATERIAL_UPDATE, MATERIAL_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.unit_of_measure_conversion import (
    UnitOfMeasureConversionCreate,
    UnitOfMeasureConversionPatch,
    UnitOfMeasureConversionResponse,
)
from app.services.unit_of_measure_conversion_service import UnitOfMeasureConversionService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_uom_conversions(
    skip: int = 0,
    limit: int = 500,
    material_id: uuid.UUID | None = None,
    global_only: bool = Query(False, description="Yalnızca malzemeye bağlı olmayan (global) dönüşümler"),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = UnitOfMeasureConversionService(session)
    rows = await service.list_conversions(
        material_id=material_id,
        global_only=global_only,
        skip=skip,
        limit=limit,
    )
    return APIResponse(
        data=[UnitOfMeasureConversionResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.get("/{conversion_id}", response_model=APIResponse)
async def get_uom_conversion(
    conversion_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = UnitOfMeasureConversionService(session)
    row = await service.get(conversion_id)
    if not row:
        raise ERPException(status_code=404, detail="Birim dönüşümü bulunamadı.")
    return APIResponse(
        data=UnitOfMeasureConversionResponse.model_validate(row).model_dump(mode="json"),
    )


@router.post("", response_model=APIResponse)
async def create_uom_conversion(
    body: UnitOfMeasureConversionCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_CREATE)),
) -> APIResponse:
    service = UnitOfMeasureConversionService(session)
    try:
        row = await service.create(body)
    except DuplicateRecordError:
        raise
    return APIResponse(
        message="Birim dönüşümü oluşturuldu.",
        data=UnitOfMeasureConversionResponse.model_validate(row).model_dump(mode="json"),
    )


@router.patch("/{conversion_id}", response_model=APIResponse)
async def patch_uom_conversion(
    conversion_id: uuid.UUID,
    body: UnitOfMeasureConversionPatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    service = UnitOfMeasureConversionService(session)
    try:
        row = await service.patch(conversion_id, body)
    except DuplicateRecordError:
        raise
    if not row:
        raise ERPException(status_code=404, detail="Birim dönüşümü bulunamadı.")
    return APIResponse(
        message="Birim dönüşümü güncellendi.",
        data=UnitOfMeasureConversionResponse.model_validate(row).model_dump(mode="json"),
    )
