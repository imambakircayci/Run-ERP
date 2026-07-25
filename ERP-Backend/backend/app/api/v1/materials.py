import uuid

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, get_tenant_uuid
from app.core.exceptions import DuplicateRecordError, ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.material import (
    MaterialBulkImportJobRequest,
    MaterialBulkImportRequest,
    MaterialCreate,
    MaterialMovementAnalytics,
    MaterialPatch,
    MaterialResponse,
)
from app.schemas.material_alternative import MaterialAlternativeCreate, MaterialAlternativeResponse
from app.schemas.material_customer import MaterialCustomerCreate, MaterialCustomerResponse
from app.schemas.material_price_history import MaterialPriceHistoryCreate, MaterialPriceHistoryResponse
from app.services.material_import_job_service import (
    create_material_import_job,
    get_material_import_job,
    job_to_status_response,
)
from app.services.material_image_service import MaterialImageService
from app.services.material_relation_service import MaterialRelationService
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
    _user: User = Depends(get_current_user),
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
    procurement_type: str | None = Query(
        None,
        description="Virgülle tedarik tipleri — örn: production,both (DB değeri küçük harf).",
    ),
    usable_only: bool = Query(
        False,
        description="True ise yalnız aktif + kullanımdan kaldırılmamış malzemeler döner "
        "(belge seçicileri için). Bağlama özel bloklar satır-kabul guard'ında zorlanır.",
    ),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    procurement_types: list[str] | None = None
    if procurement_type and procurement_type.strip():
        procurement_types = [
            pt.strip().lower() for pt in procurement_type.split(",") if pt.strip()
        ]
        if not procurement_types:
            procurement_types = None

    service = MaterialService(session)
    rows = await service.list_materials(
        skip=skip,
        limit=limit,
        bundle_type=bundle_type,
        bundles_only=bundles_only,
        procurement_types=procurement_types,
        usable_only=usable_only,
    )
    bmap = await service.material_branch_ids_map([r.id for r in rows])
    wmap = await service.material_warehouse_ids_map([r.id for r in rows])
    out: list[dict] = []
    for r in rows:
        d = MaterialResponse.model_validate(r).model_dump(mode="json")
        d["branch_ids"] = bmap.get(r.id, [])
        d["warehouse_ids"] = wmap.get(r.id, [])
        out.append(d)
    return APIResponse(data=out)


@router.get("/{material_id}/alternatives", response_model=APIResponse)
async def list_material_alternatives(
    material_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = MaterialRelationService(session)
    rows = await svc.list_alternatives(material_id)
    return APIResponse(data=[MaterialAlternativeResponse.model_validate(r).model_dump(mode="json") for r in rows])


@router.post("/{material_id}/alternatives", response_model=APIResponse)
async def create_material_alternative(
    material_id: uuid.UUID,
    body: MaterialAlternativeCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = MaterialRelationService(session)
    row = await svc.add_alternative(material_id, body)
    return APIResponse(
        message="Alternatif eklendi.",
        data=MaterialAlternativeResponse.model_validate(row).model_dump(mode="json"),
    )


@router.delete("/{material_id}/alternatives/{alternative_id}", response_model=APIResponse)
async def delete_material_alternative(
    material_id: uuid.UUID,
    alternative_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = MaterialRelationService(session)
    await svc.delete_alternative(material_id, alternative_id)
    return APIResponse(message="Alternatif silindi.", data=None)


@router.get("/{material_id}/customer-codes", response_model=APIResponse)
async def list_material_customer_codes(
    material_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = MaterialRelationService(session)
    rows = await svc.list_customers(material_id)
    return APIResponse(data=[MaterialCustomerResponse.model_validate(r).model_dump(mode="json") for r in rows])


@router.post("/{material_id}/customer-codes", response_model=APIResponse)
async def create_material_customer_code(
    material_id: uuid.UUID,
    body: MaterialCustomerCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = MaterialRelationService(session)
    row = await svc.add_customer(material_id, body)
    return APIResponse(
        message="Müşteri kodu eklendi.",
        data=MaterialCustomerResponse.model_validate(row).model_dump(mode="json"),
    )


@router.get("/{material_id}/price-history", response_model=APIResponse)
async def list_material_price_history(
    material_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = MaterialRelationService(session)
    rows = await svc.list_price_history(material_id)
    return APIResponse(data=[MaterialPriceHistoryResponse.model_validate(r).model_dump(mode="json") for r in rows])


@router.post("/{material_id}/price-history", response_model=APIResponse)
async def create_material_price_history(
    material_id: uuid.UUID,
    body: MaterialPriceHistoryCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    svc = MaterialRelationService(session)
    row = await svc.add_price_history(material_id, body, user_id=current_user.id)
    return APIResponse(
        message="Fiyat geçmişi kaydı eklendi.",
        data=MaterialPriceHistoryResponse.model_validate(row).model_dump(mode="json"),
    )


@router.get("/{material_id}", response_model=APIResponse)
async def get_material(
    material_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    service = MaterialService(session)
    row = await service.get(material_id)
    if not row:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
    analytics_raw = await service.get_movement_quantity_analytics(material_id)
    bmap = await service.material_branch_ids_map([material_id])
    wmap = await service.material_warehouse_ids_map([material_id])
    payload = MaterialResponse.model_validate(row).model_dump(mode="json")
    payload["branch_ids"] = bmap.get(material_id, [])
    payload["warehouse_ids"] = wmap.get(material_id, [])
    payload["movement_analytics"] = MaterialMovementAnalytics.model_validate(analytics_raw).model_dump(
        mode="json",
    )
    return APIResponse(data=payload)


@router.post("", response_model=APIResponse)
async def create_material(
    body: MaterialCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    service = MaterialService(session)
    try:
        row = await service.create(body, user_id=current_user.id)
    except DuplicateRecordError:
        raise
    except ERPException as e:
        raise ERPException(status_code=e.status_code, detail=e.detail) from e
    bmap = await service.material_branch_ids_map([row.id])
    wmap = await service.material_warehouse_ids_map([row.id])
    d = MaterialResponse.model_validate(row).model_dump(mode="json")
    d["branch_ids"] = bmap.get(row.id, [])
    d["warehouse_ids"] = wmap.get(row.id, [])
    return APIResponse(
        message="Malzeme oluşturuldu.",
        data=d,
    )


@router.post("/bulk", response_model=APIResponse)
async def create_materials_bulk(
    body: MaterialBulkImportRequest,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    service = MaterialService(session)
    try:
        out = await service.bulk_create(body, user_id=current_user.id)
    except DuplicateRecordError:
        raise
    except ERPException as e:
        raise ERPException(status_code=e.status_code, detail=e.detail) from e
    return APIResponse(
        message=f"Toplu malzeme: {out.success} başarılı, {out.failed} başarısız.",
        data=out.model_dump(mode="json"),
    )


@router.post("/bulk/jobs", response_model=APIResponse)
async def create_material_bulk_import_job(
    body: MaterialBulkImportJobRequest,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    tid = get_tenant_uuid(request)
    schema_name = request.state.schema_name
    job = await create_material_import_job(
        session,
        tenant_id=tid,
        schema_name=schema_name,
        user_id=current_user.id,
        body=body,
    )
    return APIResponse(
        message="Toplu içe aktarma işi kuyruğa alındı.",
        data={"job_id": str(job.id), "status": "pending"},
    )


@router.get("/bulk/jobs/{job_id}", response_model=APIResponse)
async def get_material_bulk_import_job(
    job_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    job = await get_material_import_job(session, job_id)
    if not job:
        raise ERPException(status_code=404, detail="İş bulunamadı.")
    return APIResponse(data=job_to_status_response(job).model_dump(mode="json"))


@router.patch("/{material_id}", response_model=APIResponse)
async def patch_material(
    material_id: uuid.UUID,
    body: MaterialPatch,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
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
    wmap = await service.material_warehouse_ids_map([row.id])
    d = MaterialResponse.model_validate(row).model_dump(mode="json")
    d["branch_ids"] = bmap.get(row.id, [])
    d["warehouse_ids"] = wmap.get(row.id, [])
    return APIResponse(
        message="Malzeme güncellendi.",
        data=d,
    )


@router.post("/{material_id}/image", response_model=APIResponse)
async def upload_material_image(
    material_id: uuid.UUID,
    request: Request,
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    service = MaterialService(session)
    row = await service.get(material_id)
    if not row:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")

    image_service = MaterialImageService()
    try:
        image_result = await image_service.save_upload(
            schema_name=request.state.schema_name,
            material_id=material_id,
            upload_file=file,
        )
    finally:
        await file.close()

    patched = await service.patch(
        material_id,
        MaterialPatch(
            image_url=image_result.image_url,
            thumbnail_url=image_result.thumbnail_url,
        ),
        user_id=current_user.id,
    )
    if not patched:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
    return APIResponse(
        message="Malzeme görseli yüklendi.",
        data={
            "image_url": image_result.image_url,
            "thumbnail_url": image_result.thumbnail_url,
            "size_bytes": image_result.size_bytes,
        },
    )


@router.delete("/{material_id}/image", response_model=APIResponse)
async def delete_material_image(
    material_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    service = MaterialService(session)
    row = await service.get(material_id)
    if not row:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")

    image_service = MaterialImageService()
    image_service.delete_images(schema_name=request.state.schema_name, material_id=material_id)
    await service.patch(
        material_id,
        MaterialPatch(image_url=None, thumbnail_url=None),
        user_id=current_user.id,
    )
    return APIResponse(message="Malzeme görseli silindi.", data=None)


@router.get("/{material_id}/image")
async def get_material_image(
    material_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> FileResponse:
    service = MaterialService(session)
    row = await service.get(material_id)
    if not row:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
    if not row.image_url:
        raise ERPException(status_code=404, detail="Malzeme görseli bulunamadı.")

    image_service = MaterialImageService()
    image_path = image_service.resolve_image_path(
        schema_name=request.state.schema_name,
        material_id=material_id,
        thumbnail=False,
    )
    if not image_path:
        raise ERPException(status_code=404, detail="Malzeme görseli bulunamadı.")

    return FileResponse(
        path=image_path,
        media_type="image/webp",
        headers={
            "Cache-Control": "private, max-age=86400",
            "ETag": image_service.build_etag(image_path),
        },
    )


@router.get("/{material_id}/image/thumb")
async def get_material_image_thumb(
    material_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> FileResponse:
    service = MaterialService(session)
    row = await service.get(material_id)
    if not row:
        raise ERPException(status_code=404, detail="Malzeme bulunamadı.")
    if not row.thumbnail_url:
        raise ERPException(status_code=404, detail="Malzeme küçük görseli bulunamadı.")

    image_service = MaterialImageService()
    image_path = image_service.resolve_image_path(
        schema_name=request.state.schema_name,
        material_id=material_id,
        thumbnail=True,
    )
    if not image_path:
        raise ERPException(status_code=404, detail="Malzeme küçük görseli bulunamadı.")

    return FileResponse(
        path=image_path,
        media_type="image/webp",
        headers={
            "Cache-Control": "private, max-age=86400",
            "ETag": image_service.build_etag(image_path),
        },
    )
