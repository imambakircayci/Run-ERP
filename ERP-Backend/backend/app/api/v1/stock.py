import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import STOCK_POST, STOCK_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.stock import StockMovementCreate, StockMovementResponse, StockResetRequest, StockTransferRequest
from app.services.stock_service import StockService

router = APIRouter()


def _user_display(u: User) -> str:
    return f"{u.full_name} ({u.email})"


@router.get("/movement-types", response_model=APIResponse)
async def list_movement_types(
    manual_only: bool = False,
    _user: User = Depends(require_permission(STOCK_VIEW)),
) -> APIResponse:
    rows = StockService.list_movement_types(manual_only=manual_only)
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
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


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
        data=service.movement_to_response(row, created_by_display=_user_display(current_user)).model_dump(
            mode="json",
        ),
    )


@router.post("/reset-balance", response_model=APIResponse)
async def reset_balance(
    body: StockResetRequest,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(STOCK_POST)),
) -> APIResponse:
    service = StockService(session)
    row = await service.reset_balance(body.material_id, body.note, user_id=current_user.id)
    if row is None:
        return APIResponse(message="Stok zaten sıfır, işlem yapılmadı.", data=None)
    return APIResponse(
        message="Stok sıfırlandı.",
        data=service.movement_to_response(row, created_by_display=_user_display(current_user)).model_dump(
            mode="json",
        ),
    )


@router.post("/transfer", response_model=APIResponse)
async def transfer_stock(
    body: StockTransferRequest,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(STOCK_POST)),
) -> APIResponse:
    service = StockService(session)
    src_mov, tgt_mov = await service.transfer_stock(
        body.source_material_id,
        body.target_material_id,
        body.quantity,
        body.note,
        user_id=current_user.id,
    )
    disp = _user_display(current_user)
    return APIResponse(
        message="Stok transferi tamamlandı.",
        data={
            "source_movement": service.movement_to_response(src_mov, created_by_display=disp).model_dump(
                mode="json",
            ),
            "target_movement": service.movement_to_response(tgt_mov, created_by_display=disp).model_dump(
                mode="json",
            ),
        },
    )
