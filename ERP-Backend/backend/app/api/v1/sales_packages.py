"""Satış paketi (set / kit) uçları — /sales/packages.

Liste → detay (görüntüle/değiştir) modeli. Malzeme bundle'ı ve mal hareketi
mekanizmasından bağımsızdır; yalnızca satış paketi tanımını yönetir.
"""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_current_user, get_sales_package_service
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales_package import (
    SalesPackageAutoNameRequest,
    SalesPackageCreate,
    SalesPackageUpdate,
)
from app.services.sales_package_service import SalesPackageService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_packages(
    q: str | None = Query(None, description="Paket no / ad araması"),
    status: str | None = Query(None, description="draft | active | passive"),
    valid_on: date | None = Query(None, description="Bu tarihte geçerli paketler (YYYY-MM-DD)"),
    skip: int = 0,
    limit: int = 200,
    service: SalesPackageService = Depends(get_sales_package_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    items = await service.list_packages(q=q, status=status, valid_on=valid_on, skip=skip, limit=limit)
    return APIResponse(data=[i.model_dump(mode="json") for i in items])


@router.post("/preview-auto-name", response_model=APIResponse)
async def preview_auto_name(
    payload: SalesPackageAutoNameRequest,
    service: SalesPackageService = Depends(get_sales_package_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    name = await service.build_auto_name_from_lines(payload.lines)
    return APIResponse(data={"name": name})


@router.post("", response_model=APIResponse)
async def create_package(
    payload: SalesPackageCreate,
    service: SalesPackageService = Depends(get_sales_package_service),
    user: User = Depends(get_current_user),
) -> APIResponse:
    pkg = await service.create_package(payload, user_id=user.id)
    read = await service.to_read(pkg)
    return APIResponse(data=read.model_dump(mode="json"), message="Paket oluşturuldu.")


@router.get("/{package_id}", response_model=APIResponse)
async def get_package(
    package_id: uuid.UUID,
    service: SalesPackageService = Depends(get_sales_package_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    pkg = await service.get_package(package_id)
    if not pkg:
        raise ERPException(status_code=404, detail="Paket bulunamadı.")
    read = await service.to_read(pkg)
    return APIResponse(data=read.model_dump(mode="json"))


@router.put("/{package_id}", response_model=APIResponse)
async def update_package(
    package_id: uuid.UUID,
    payload: SalesPackageUpdate,
    service: SalesPackageService = Depends(get_sales_package_service),
    user: User = Depends(get_current_user),
) -> APIResponse:
    pkg = await service.update_package(package_id, payload, user_id=user.id)
    read = await service.to_read(pkg)
    return APIResponse(data=read.model_dump(mode="json"), message="Paket güncellendi.")


@router.delete("/{package_id}", response_model=APIResponse)
async def delete_package(
    package_id: uuid.UUID,
    service: SalesPackageService = Depends(get_sales_package_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    pkg = await service.soft_delete(package_id)
    read = await service.to_read(pkg)
    return APIResponse(data=read.model_dump(mode="json"), message="Paket pasife alındı.")


@router.post("/{package_id}/activate", response_model=APIResponse)
async def activate_package(
    package_id: uuid.UUID,
    service: SalesPackageService = Depends(get_sales_package_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    pkg = await service.set_status(package_id, "active")
    read = await service.to_read(pkg)
    return APIResponse(data=read.model_dump(mode="json"), message="Paket aktifleştirildi.")


@router.post("/{package_id}/clone", response_model=APIResponse)
async def clone_package(
    package_id: uuid.UUID,
    service: SalesPackageService = Depends(get_sales_package_service),
    user: User = Depends(get_current_user),
) -> APIResponse:
    pkg = await service.clone_package(package_id, user_id=user.id)
    read = await service.to_read(pkg)
    return APIResponse(data=read.model_dump(mode="json"), message="Paket kopyalandı.")
