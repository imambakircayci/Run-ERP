import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.permissions import MATERIAL_UPDATE, MATERIAL_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.material_supplier import (
    MaterialSupplierCreate,
    MaterialSupplierPatch,
    MaterialSupplierResponse,
)
from app.services.material_supplier_service import MaterialSupplierService

router = APIRouter()


@router.get("/{material_id}/suppliers", response_model=APIResponse)
async def list_material_suppliers(
    material_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = MaterialSupplierService(session)
    rows = await service.list_for_material(material_id)
    return APIResponse(
        data=[MaterialSupplierResponse.model_validate(r).model_dump(mode="json") for r in rows],
    )


@router.post("/{material_id}/suppliers", response_model=APIResponse)
async def create_material_supplier(
    material_id: uuid.UUID,
    body: MaterialSupplierCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    service = MaterialSupplierService(session)
    try:
        row = await service.create(material_id, body)
    except DuplicateRecordError:
        raise
    return APIResponse(
        message="Tedarikçi ataması oluşturuldu.",
        data=MaterialSupplierResponse.model_validate(row).model_dump(mode="json"),
    )


@router.patch("/{material_id}/suppliers/{link_id}", response_model=APIResponse)
async def patch_material_supplier(
    material_id: uuid.UUID,
    link_id: uuid.UUID,
    body: MaterialSupplierPatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    service = MaterialSupplierService(session)
    row = await service.patch(link_id, material_id, body)
    if not row:
        raise ERPException(status_code=404, detail="Tedarikçi kaydı bulunamadı.")
    return APIResponse(
        message="Tedarikçi ataması güncellendi.",
        data=MaterialSupplierResponse.model_validate(row).model_dump(mode="json"),
    )


@router.delete("/{material_id}/suppliers/{link_id}", response_model=APIResponse)
async def delete_material_supplier(
    material_id: uuid.UUID,
    link_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    service = MaterialSupplierService(session)
    ok = await service.delete(link_id, material_id)
    if not ok:
        raise ERPException(status_code=404, detail="Tedarikçi kaydı bulunamadı.")
    return APIResponse(message="Tedarikçi ataması silindi.")
