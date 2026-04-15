import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import DuplicateRecordError, ERPException
from app.core.permissions import MATERIAL_CREATE, MATERIAL_UPDATE, MATERIAL_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.material import (
    MaterialCreate,
    MaterialMovementAnalytics,
    MaterialPatch,
    MaterialResponse,
)
from app.services.material_service import MaterialService

router = APIRouter()


@router.get("/next-number", response_model=APIResponse)
async def get_next_material_number(
    category: str | None = Query(
        None,
        description="Malzeme türü veya paket: raw_material, semi_finished, finished_good, trading_good, "
        "service, static_package, dynamic_package. Boşsa finished_good (M-).",
    ),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = MaterialService(session)
    next_number = await service.next_suggested_material_number(category)
    return APIResponse(data={"next_number": next_number})


@router.get("", response_model=APIResponse)
async def list_materials(
    skip: int = 0,
    limit: int = 200,
    bundle_type: str | None = None,
    bundles_only: bool = False,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = MaterialService(session)
    rows = await service.list_materials(
        skip=skip, limit=limit, bundle_type=bundle_type, bundles_only=bundles_only
    )
    bmap = await service.material_branch_ids_map([r.id for r in rows])
    out: list[dict] = []
    for r in rows:
        d = MaterialResponse.model_validate(r).model_dump(mode="json")
        d["branch_ids"] = bmap.get(r.id, [])
        out.append(d)
    return APIResponse(data=out)


@router.get("/{material_id}", response_model=APIResponse)
async def get_material(
    material_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    service = MaterialService(session)
    row = await service.get(material_id)
    if not row:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
    analytics_raw = await service.get_movement_quantity_analytics(material_id)
    bmap = await service.material_branch_ids_map([material_id])
    payload = MaterialResponse.model_validate(row).model_dump(mode="json")
    payload["branch_ids"] = bmap.get(material_id, [])
    payload["movement_analytics"] = MaterialMovementAnalytics.model_validate(analytics_raw).model_dump(
        mode="json",
    )
    return APIResponse(data=payload)


@router.post("", response_model=APIResponse)
async def create_material(
    body: MaterialCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(MATERIAL_CREATE)),
) -> APIResponse:
    service = MaterialService(session)
    try:
        row = await service.create(body, user_id=current_user.id)
    except DuplicateRecordError:
        raise
    except ERPException as e:
        raise ERPException(status_code=e.status_code, detail=e.detail) from e
    bmap = await service.material_branch_ids_map([row.id])
    d = MaterialResponse.model_validate(row).model_dump(mode="json")
    d["branch_ids"] = bmap.get(row.id, [])
    return APIResponse(
        message="Malzeme oluşturuldu.",
        data=d,
    )


@router.patch("/{material_id}", response_model=APIResponse)
async def patch_material(
    material_id: uuid.UUID,
    body: MaterialPatch,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    service = MaterialService(session)
    try:
        row = await service.patch(material_id, body, user_id=current_user.id)
    except DuplicateRecordError:
        raise
    except ERPException as e:
        raise ERPException(status_code=e.status_code, detail=e.detail) from e
    if not row:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
    bmap = await service.material_branch_ids_map([row.id])
    d = MaterialResponse.model_validate(row).model_dump(mode="json")
    d["branch_ids"] = bmap.get(row.id, [])
    return APIResponse(
        message="Malzeme güncellendi.",
        data=d,
    )