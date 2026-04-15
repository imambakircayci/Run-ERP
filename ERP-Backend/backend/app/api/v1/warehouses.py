import uuid

from fastapi import APIRouter, Depends

from app.api.deps import get_warehouse_service, require_any_permission, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import MATERIAL_VIEW, STOCK_VIEW, WAREHOUSE_MANAGE
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.warehouse import WarehouseCreate, WarehouseResponse, WarehouseUpdate
from app.services.warehouse_service import WarehouseService

router = APIRouter()


def _to_response(w) -> dict:
    return WarehouseResponse.model_validate(w).model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_warehouses(
    active_only: bool = False,
    service: WarehouseService = Depends(get_warehouse_service),
    _user: User = Depends(require_any_permission(MATERIAL_VIEW, STOCK_VIEW)),
) -> APIResponse:
    await service.ensure_default_warehouse()
    rows = await service.list_warehouses(active_only=active_only)
    return APIResponse(data=[_to_response(r) for r in rows])


@router.post("", response_model=APIResponse)
async def create_warehouse(
    body: WarehouseCreate,
    service: WarehouseService = Depends(get_warehouse_service),
    _user: User = Depends(require_permission(WAREHOUSE_MANAGE)),
) -> APIResponse:
    wh = await service.create(body)
    return APIResponse(message="Depo oluşturuldu.", data=_to_response(wh))


@router.patch("/{warehouse_id}", response_model=APIResponse)
async def update_warehouse(
    warehouse_id: uuid.UUID,
    body: WarehouseUpdate,
    service: WarehouseService = Depends(get_warehouse_service),
    _user: User = Depends(require_permission(WAREHOUSE_MANAGE)),
) -> APIResponse:
    wh = await service.update(warehouse_id, body)
    if not wh:
        raise ERPException(status_code=404, detail="Depo bulunamadı.")
    return APIResponse(message="Depo güncellendi.", data=_to_response(wh))


@router.post("/{warehouse_id}/set-default", response_model=APIResponse)
async def set_default_warehouse(
    warehouse_id: uuid.UUID,
    service: WarehouseService = Depends(get_warehouse_service),
    _user: User = Depends(require_permission(WAREHOUSE_MANAGE)),
) -> APIResponse:
    wh = await service.set_default(warehouse_id)
    if not wh:
        raise ERPException(status_code=404, detail="Depo bulunamadı veya pasif.")
    return APIResponse(message="Varsayılan depo güncellendi.", data=_to_response(wh))
