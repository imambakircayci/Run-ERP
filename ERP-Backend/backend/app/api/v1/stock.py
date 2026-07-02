import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query

from app.api.deps import (
    get_current_user,
    get_stock_service,
    get_tenant_stock_settings_service,
)
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.warehouse import TenantStockSettingsResponse, TenantStockSettingsUpdate
from app.schemas.stock import (
    StockMovementBatchRequest,
    StockMovementCreate,
    StockResetRequest,
    StockTransferRequest,
    StockWarehouseTransferBatchRequest,
    StockWarehouseTransferRequest,
)
from app.services.stock_service import StockService
from app.services.tenant_stock_settings_service import TenantStockSettingsService

router = APIRouter()


def _user_display(u: User) -> str:
    return f"{u.full_name} ({u.email})"


@router.get("/tenant-settings", response_model=APIResponse)
async def get_tenant_stock_settings(
    svc: TenantStockSettingsService = Depends(get_tenant_stock_settings_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    t = await svc.get_settings()
    payload = TenantStockSettingsResponse(
        stock_multi_warehouse_enabled=bool(getattr(t, "stock_multi_warehouse_enabled", False)),
    )
    return APIResponse(data=payload.model_dump(mode="json"))


@router.patch("/tenant-settings", response_model=APIResponse)
async def patch_tenant_stock_settings(
    body: TenantStockSettingsUpdate,
    svc: TenantStockSettingsService = Depends(get_tenant_stock_settings_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    t = await svc.update_multi_warehouse(body.stock_multi_warehouse_enabled)
    payload = TenantStockSettingsResponse(
        stock_multi_warehouse_enabled=bool(getattr(t, "stock_multi_warehouse_enabled", False)),
    )
    return APIResponse(
        message="Stok ayarları güncellendi.",
        data=payload.model_dump(mode="json"),
    )


@router.get("/movement-types", response_model=APIResponse)
async def list_movement_types(
    manual_only: bool = False,
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = StockService.list_movement_types(manual_only=manual_only)
    return APIResponse(data=rows)


@router.get("/balances", response_model=APIResponse)
async def list_balances(
    skip: int = 0,
    limit: int = 500,
    warehouse_id: uuid.UUID | None = Query(None),
    material_id: uuid.UUID | None = Query(None),
    service: StockService = Depends(get_stock_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_balances(
        skip=skip,
        limit=limit,
        warehouse_id=warehouse_id,
        material_id=material_id,
    )
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.get("/balances/{material_id}", response_model=APIResponse)
async def get_balance(
    material_id: uuid.UUID,
    warehouse_id: uuid.UUID | None = Query(None),
    service: StockService = Depends(get_stock_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.get_balance(material_id, warehouse_id=warehouse_id)
    if not row:
        raise ERPException(status_code=404, detail="Bu malzeme için stok bakiyesi yok.")
    return APIResponse(data=row.model_dump(mode="json"))


@router.get("/movements", response_model=APIResponse)
async def list_movements(
    material_id: uuid.UUID | None = None,
    warehouse_id: uuid.UUID | None = None,
    movement_type: str | None = Query(None, min_length=3, max_length=3),
    skip: int = 0,
    limit: int = 200,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    service: StockService = Depends(get_stock_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_movements(
        material_id=material_id,
        warehouse_id=warehouse_id,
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
    service: StockService = Depends(get_stock_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.post_movement(body, user_id=current_user.id)
    return APIResponse(
        message="Stok hareketi kaydedildi.",
        data=service.movement_to_response(row, created_by_display=_user_display(current_user)).model_dump(
            mode="json",
        ),
    )


@router.post("/movements/batch", response_model=APIResponse)
async def post_movements_batch(
    body: StockMovementBatchRequest,
    service: StockService = Depends(get_stock_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Çok-satırlı manuel hareket: tüm satırlar tek request/transaction'da; biri 4xx alırsa
    `get_db_session` exception'da tüm batch'i rollback eder (kısmi belge oluşmaz)."""
    disp = _user_display(current_user)
    rows = []
    for item in body.items:
        row = await service.post_movement(item, user_id=current_user.id)
        rows.append(
            service.movement_to_response(row, created_by_display=disp).model_dump(mode="json"),
        )
    return APIResponse(message=f"{len(rows)} stok hareketi kaydedildi.", data=rows)


@router.post("/warehouse-transfer", response_model=APIResponse)
async def warehouse_transfer(
    body: StockWarehouseTransferRequest,
    service: StockService = Depends(get_stock_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    out301, out303 = await service.post_warehouse_transfer(
        from_warehouse_id=body.from_warehouse_id,
        to_warehouse_id=body.to_warehouse_id,
        material_id=body.material_id,
        quantity=body.quantity,
        note=body.note,
        user_id=current_user.id,
    )
    disp = _user_display(current_user)
    return APIResponse(
        message="Depolar arası transfer tamamlandı.",
        data={
            "out_movement": service.movement_to_response(out301, created_by_display=disp).model_dump(mode="json"),
            "in_movement": service.movement_to_response(out303, created_by_display=disp).model_dump(mode="json"),
        },
    )


@router.post("/warehouse-transfer/batch", response_model=APIResponse)
async def warehouse_transfer_batch(
    body: StockWarehouseTransferBatchRequest,
    service: StockService = Depends(get_stock_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Çok-satırlı depolar arası transfer: tüm satırlar tek request/transaction'da (all-or-nothing)."""
    disp = _user_display(current_user)
    out = []
    for item in body.items:
        out301, out303 = await service.post_warehouse_transfer(
            from_warehouse_id=item.from_warehouse_id,
            to_warehouse_id=item.to_warehouse_id,
            material_id=item.material_id,
            quantity=item.quantity,
            note=item.note,
            user_id=current_user.id,
        )
        out.append(
            {
                "out_movement": service.movement_to_response(out301, created_by_display=disp).model_dump(mode="json"),
                "in_movement": service.movement_to_response(out303, created_by_display=disp).model_dump(mode="json"),
            },
        )
    return APIResponse(message=f"{len(out)} transfer tamamlandı.", data=out)


@router.post("/reset-balance", response_model=APIResponse)
async def reset_balance(
    body: StockResetRequest,
    service: StockService = Depends(get_stock_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    row = await service.reset_balance(
        body.material_id,
        body.note,
        warehouse_id=body.warehouse_id,
        user_id=current_user.id,
    )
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
    service: StockService = Depends(get_stock_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    src_mov, tgt_mov = await service.transfer_stock(
        body.source_material_id,
        body.target_material_id,
        body.quantity,
        body.note,
        warehouse_id=body.warehouse_id,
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