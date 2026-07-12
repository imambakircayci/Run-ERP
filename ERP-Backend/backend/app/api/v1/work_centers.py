"""İş merkezi (work center) CRUD + kapasite yükü uçları (ÜR-7)."""

import uuid
from datetime import date

from fastapi import APIRouter, Depends

from app.api.deps import get_current_user, get_production_service
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.production_scheduling import (
    WorkCenterCreate,
    WorkCenterLoadResponse,
    WorkCenterResponse,
    WorkCenterUpdate,
)
from app.services.production_service import ProductionService

router = APIRouter()


@router.post("", response_model=APIResponse)
async def create_work_center(
    body: WorkCenterCreate,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    wc = await service.create_work_center(body)
    return APIResponse(message="İş merkezi oluşturuldu.",
                       data=WorkCenterResponse.model_validate(wc).model_dump(mode="json"))


@router.get("", response_model=APIResponse)
async def list_work_centers(
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_work_centers()
    return APIResponse(data=[WorkCenterResponse.model_validate(r).model_dump(mode="json") for r in rows])


@router.patch("/{work_center_id}", response_model=APIResponse)
async def update_work_center(
    work_center_id: uuid.UUID,
    body: WorkCenterUpdate,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    wc = await service.update_work_center(work_center_id, body)
    return APIResponse(message="İş merkezi güncellendi.",
                       data=WorkCenterResponse.model_validate(wc).model_dump(mode="json"))


@router.get("/{work_center_id}/load", response_model=APIResponse)
async def work_center_load(
    work_center_id: uuid.UUID,
    date_from: date,
    date_to: date,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    data = await service.work_center_load(work_center_id, date_from, date_to)
    return APIResponse(data=WorkCenterLoadResponse.model_validate(data).model_dump(mode="json"))
