"""Üretim emirleri API."""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_current_user, get_production_service
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.production import (
    PlannedSalesProductionOrdersReleaseBody,
    ProductionBulkConfirm,
    ProductionConfirmUnitBody,
    ProductionOrderConfirm,
    ProductionOrderCreateManual,
)
from app.schemas.production_scheduling import ProductionScheduleRequest, ProductionScheduleResponse
from app.services.production_service import ProductionService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_production_orders(
    status: str | None = Query(None, description="PLANNED, RELEASED, PARTIALLY_CONFIRMED, COMPLETED, CANCELLED"),
    sales_order_id: uuid.UUID | None = Query(
        None,
        description="Kaynak siparişe göre süzüm (siparişten planlanmış üretim emirleri).",
    ),
    skip: int = 0,
    limit: int = 200,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_orders(status=status, sales_order_id=sales_order_id, skip=skip, limit=limit)
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.post("", response_model=APIResponse)
async def create_production_order_manual(
    body: ProductionOrderCreateManual,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.create_manual(body, user_id=current_user.id)
    return APIResponse(message="Üretim emri oluşturuldu.", data=res.model_dump(mode="json"))


@router.get("/by-barcode/{token}", response_model=APIResponse)
async def get_production_order_by_barcode(
    token: str,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.get_by_barcode(token)
    if not res:
        raise ERPException(status_code=404, detail="Barkod ile emir bulunamadı.")
    return APIResponse(data=res.model_dump(mode="json"))


@router.get("/by-order-no/{order_no}", response_model=APIResponse)
async def get_production_order_by_order_no(
    order_no: str,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.get_order_by_order_no(order_no)
    if not res:
        raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
    return APIResponse(data=res.model_dump(mode="json"))


@router.get("/sales-order/{sales_order_id}/plan", response_model=APIResponse)
async def get_production_plan_for_sales_order(
    sales_order_id: uuid.UUID,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.get_sales_order_plan(sales_order_id)
    return APIResponse(data=res.model_dump(mode="json"))


@router.post("/confirm-unit", response_model=APIResponse)
async def confirm_production_unit(
    body: ProductionConfirmUnitBody,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.confirm_unit_by_barcode(
        body.unit_barcode,
        user_id=current_user.id,
        note=body.note,
    )
    return APIResponse(
        message="Birim teyitlendi.",
        data=res.model_dump(mode="json"),
    )


@router.post("/plan-from-sales-order/{sales_order_id}", response_model=APIResponse)
async def plan_production_from_sales_order(
    sales_order_id: uuid.UUID,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.plan_from_sales_order(sales_order_id, user_id=current_user.id)
    return APIResponse(
        message="Siparişten üretim planı çalıştırıldı.",
        data=res.model_dump(mode="json"),
    )


@router.post("/bulk-confirm-remaining", response_model=APIResponse)
async def bulk_confirm_production_remaining(
    body: ProductionBulkConfirm,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.bulk_confirm_remaining(body, user_id=current_user.id)
    return APIResponse(
        message=f"{len(rows)} emir için kalan miktar teyit edildi.",
        data=[r.model_dump(mode="json") for r in rows],
    )


@router.get("/planned-sales-orders", response_model=APIResponse)
async def list_planned_sales_production_orders(
    status: str | None = Query(
        None,
        description="Öntanımlı: PLANNED. Tüm durumlar için ALL veya * gönderin.",
    ),
    sales_order_id: uuid.UUID | None = Query(None, description="Kaynak satış siparişi UUID"),
    document_no: str | None = Query(None, description="Satış belge numarasında arama (içerir)"),
    material: str | None = Query(None, description="Mamul kod veya adında arama (içerir)"),
    target_date_from: date | None = Query(None),
    target_date_to: date | None = Query(None),
    skip: int = 0,
    limit: int = 200,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_planned_sales_production_orders(
        status_param=status,
        sales_order_id=sales_order_id,
        document_no=document_no,
        material=material,
        target_date_from=target_date_from,
        target_date_to=target_date_to,
        skip=skip,
        limit=limit,
    )
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.post("/planned-sales-orders/release", response_model=APIResponse)
async def release_planned_sales_production_orders_bulk(
    body: PlannedSalesProductionOrdersReleaseBody,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.bulk_release_planned_sales_orders(body.order_ids, user_id=current_user.id)
    return APIResponse(
        message="Toplu serbest bırakma tamamlandı.",
        data=res.model_dump(mode="json"),
    )


@router.get("/{order_id}", response_model=APIResponse)
async def get_production_order(
    order_id: uuid.UUID,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.get_order(order_id)
    if not res:
        raise ERPException(status_code=404, detail="Üretim emri bulunamadı.")
    return APIResponse(data=res.model_dump(mode="json"))


@router.post("/{order_id}/release", response_model=APIResponse)
async def release_production_order(
    order_id: uuid.UUID,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.release_order(order_id, user_id=current_user.id)
    return APIResponse(
        message="Emir serbest bırakıldı; alt üretim ve satınalma ihtiyaçları işlendi.",
        data=res.model_dump(mode="json"),
    )


@router.post("/{order_id}/confirm", response_model=APIResponse)
async def confirm_production_order(
    order_id: uuid.UUID,
    body: ProductionOrderConfirm,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.confirm_order(order_id, body, user_id=current_user.id)
    return APIResponse(message="Üretim teyitlendi; stok hareketleri oluşturuldu.", data=res.model_dump(mode="json"))


@router.post("/{order_id}/schedule", response_model=APIResponse)
async def schedule_production_order(
    order_id: uuid.UUID,
    body: ProductionScheduleRequest,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """ÜR-7: Üretim emrini bir iş merkezine sonlu-kapasite ile ileri çizelgeler."""
    sched = await service.schedule_order(order_id, body.work_center_id, body.start_date)
    return APIResponse(message="Üretim emri çizelgelendi.",
                       data=ProductionScheduleResponse.model_validate(sched).model_dump(mode="json"))


@router.post("/{order_id}/confirm-reversal", response_model=APIResponse)
async def reverse_production_confirmation(
    order_id: uuid.UUID,
    service: ProductionService = Depends(get_production_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """ÜR-5: Üretim teyit storno — yanlış teyidi geri alır (262/132), emri RELEASED'a döndürür."""
    res = await service.reverse_confirmations(order_id, user_id=current_user.id)
    return APIResponse(message="Üretim teyidi geri alındı (storno); stok hareketleri tersine çevrildi.",
                       data=res.model_dump(mode="json"))


@router.post("/{order_id}/cancel", response_model=APIResponse)
async def cancel_production_order(
    order_id: uuid.UUID,
    service: ProductionService = Depends(get_production_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    res = await service.cancel_order(order_id)
    return APIResponse(message="Üretim emri iptal edildi.", data=res.model_dump(mode="json"))
