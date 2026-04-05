import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import STOCK_POST, STOCK_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.stock import StockMovementCreate, StockMovementResponse
from app.services.stock_service import StockService

router = APIRouter()


@router.get("/movement-types", response_model=APIResponse)
async def list_movement_types(
    _user: User = Depends(require_permission(STOCK_VIEW)),
) -> APIResponse:
    rows = StockService.list_movement_types()
    return APIResponse(data=rows)


@router.get("/balances", response_model=APIResponse)
async def list_balances(
    skip: int = 0,
    limit: int = 500,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(STOCK_VIEW)),
) -> APIResponse:
    service = StockService(session)
    rows = await service.list_balances(skip=skip, limit=limit)
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/balances/{material_id}", response_model=APIResponse)
async def get_balance(
    material_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(STOCK_VIEW)),
) -> APIResponse:
    service = StockService(session)
    row = await service.get_balance(material_id)
    if not row:
        raise ERPException(status_code=404, detail="Bu malzeme için stok bakiyesi yok.")
    return APIResponse(data=row.model_dump(mode="json"))


@router.get("/movements", response_model=APIResponse)
async def list_movements(
    material_id: uuid.UUID | None = None,
    movement_type: str | None = Query(None, min_length=3, max_length=3),
    skip: int = 0,
    limit: int = 200,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(STOCK_VIEW)),
) -> APIResponse:
    service = StockService(session)
    rows = await service.list_movements(
        material_id=material_id,
        movement_type=movement_type,
        skip=skip,
        limit=limit,
        date_from=date_from,
        date_to=date_to,
    )
    return APIResponse(
        data=[StockMovementResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.post("/movements", response_model=APIResponse)
async def post_movement(
    body: StockMovementCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(STOCK_POST)),
) -> APIResponse:
    service = StockService(session)
    row = await service.post_movement(body, user_id=current_user.id)
    return APIResponse(
        message="Stok hareketi kaydedildi.",
        data=StockMovementResponse.model_validate(row).model_dump(mode="json"),
    )
