import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from app.api.deps import get_bom_service, get_current_user
from app.core.exceptions import DuplicateRecordError, ERPException
from app.models.user import User
from app.schemas.bom import BomHeaderCreate, BomHeaderPatch, BomProduceRequest, BomRevisionEntryResponse
from app.schemas.common import APIResponse
from app.schemas.stock import StockMovementResponse
from app.services.bom_service import BomService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_boms(
    skip: int = 0,
    limit: int = 200,
    service: BomService = Depends(get_bom_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_all(skip=skip, limit=limit)
    out = []
    for h in rows:
        out.append((await service.to_response(h)).model_dump(mode="json"))
    return APIResponse(data=out)


@router.get("/by-material/{material_id}", response_model=APIResponse)
async def list_boms_by_material(
    material_id: uuid.UUID,
    service: BomService = Depends(get_bom_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.list_by_material(material_id)
    out = []
    for h in rows:
        out.append((await service.to_response(h)).model_dump(mode="json"))
    return APIResponse(data=out)


@router.get("/{bom_id}", response_model=APIResponse)
async def get_bom(
    bom_id: uuid.UUID,
    service: BomService = Depends(get_bom_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    header = await service.get(bom_id)
    if not header:
        raise ERPException(status_code=404, detail="BOM bulunamadı.")
    resp = await service.to_response(header)
    return APIResponse(data=resp.model_dump(mode="json"))


@router.get("/{bom_id}/revisions", response_model=APIResponse)
async def bom_revisions(
    bom_id: uuid.UUID,
    service: BomService = Depends(get_bom_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    if await service.get(bom_id) is None:
        raise ERPException(status_code=404, detail="BOM bulunamadı.")
    rows = await service.list_revisions(bom_id)
    out = [BomRevisionEntryResponse.model_validate(r).model_dump(mode="json") for r in rows]
    return APIResponse(data=out)


@router.get("/{bom_id}/stock-check", response_model=APIResponse)
async def bom_stock_check(
    bom_id: uuid.UUID,
    quantity: Decimal = Query(Decimal("1"), gt=0, description="Üretim miktarı (BOM bazına göre)"),
    service: BomService = Depends(get_bom_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await service.stock_check(bom_id, quantity)
    if rows is None:
        raise ERPException(status_code=404, detail="BOM bulunamadı.")
    return APIResponse(data=[r.model_dump(mode="json") for r in rows])


@router.post("", response_model=APIResponse)
async def create_bom(
    body: BomHeaderCreate,
    service: BomService = Depends(get_bom_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        header = await service.create(body, user_id=current_user.id)
    except DuplicateRecordError:
        raise
    resp = await service.to_response(header)
    return APIResponse(
        message="BOM oluşturuldu.",
        data=resp.model_dump(mode="json"),
    )


@router.patch("/{bom_id}", response_model=APIResponse)
async def patch_bom(
    bom_id: uuid.UUID,
    body: BomHeaderPatch,
    service: BomService = Depends(get_bom_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    header = await service.patch(bom_id, body, user_id=current_user.id)
    if not header:
        raise ERPException(status_code=404, detail="BOM bulunamadı.")
    resp = await service.to_response(header)
    return APIResponse(
        message="BOM güncellendi.",
        data=resp.model_dump(mode="json"),
    )


@router.post("/{bom_id}/activate", response_model=APIResponse)
async def activate_bom(
    bom_id: uuid.UUID,
    service: BomService = Depends(get_bom_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    header = await service.activate(bom_id, user_id=current_user.id)
    if not header:
        raise ERPException(status_code=404, detail="BOM bulunamadı.")
    resp = await service.to_response(header)
    return APIResponse(
        message="BOM etkinleştirildi.",
        data=resp.model_dump(mode="json"),
    )


@router.post("/{bom_id}/deactivate", response_model=APIResponse)
async def deactivate_bom(
    bom_id: uuid.UUID,
    service: BomService = Depends(get_bom_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    header = await service.deactivate(bom_id, user_id=current_user.id)
    if not header:
        raise ERPException(status_code=404, detail="BOM bulunamadı.")
    resp = await service.to_response(header)
    return APIResponse(
        message="BOM pasifleştirildi.",
        data=resp.model_dump(mode="json"),
    )


@router.get("/{bom_id}/tree", response_model=APIResponse)
async def bom_tree(
    bom_id: uuid.UUID,
    service: BomService = Depends(get_bom_service),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    tree = await service.build_tree(bom_id)
    if not tree:
        raise ERPException(status_code=404, detail="BOM bulunamadı.")
    return APIResponse(data=tree.model_dump(mode="json"))


@router.post("/{bom_id}/produce", response_model=APIResponse)
async def bom_produce(
    bom_id: uuid.UUID,
    body: BomProduceRequest,
    service: BomService = Depends(get_bom_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    movements = await service.produce(bom_id, body.quantity, user_id=current_user.id)
    return APIResponse(
        message="Üretim hareketleri oluşturuldu.",
        data=[
            StockMovementResponse.model_validate(m).model_dump(mode="json") for m in movements
        ],
    )


@router.post("/{bom_id}/explode", response_model=APIResponse)
async def bom_explode_bundle(
    bom_id: uuid.UUID,
    body: BomProduceRequest,
    service: BomService = Depends(get_bom_service),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Dinamik paket satışında bileşenleri stoktan düşer (paketin kendi stoğu tutulmaz)."""
    movements = await service.explode_bundle_for_sale(bom_id, body.quantity, user_id=current_user.id)
    return APIResponse(
        message="Dinamik paket bileşenleri stoktan düşüldü.",
        data=[
            StockMovementResponse.model_validate(m).model_dump(mode="json") for m in movements
        ],
    )