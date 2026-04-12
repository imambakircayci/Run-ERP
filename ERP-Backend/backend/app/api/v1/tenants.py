import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import ERPException
from app.api.deps import verify_system_api_key
from app.db.session import get_db_session
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.tenant import (
    TenantCreate,
    TenantCurrentSummary,
    TenantResponse,
    TenantStatusUpdate,
)
from app.services.tenant_service import TenantService

router = APIRouter()


@router.post(
    "",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def create_tenant(
    body: TenantCreate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = TenantService(session)
    tenant = await service.create_tenant(body)
    return APIResponse(
        message="Tenant başarıyla oluşturuldu.",
        data=TenantResponse.model_validate(tenant).model_dump(mode="json"),
    )


@router.get(
    "",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def list_tenants(
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = TenantService(session)
    tenants = await service.list_tenants_for_admin()
    return APIResponse(
        data=[t.model_dump(mode="json") for t in tenants],
    )


@router.get(
    "/{tenant_id}/users-overview",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def get_tenant_users_overview(
    tenant_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = TenantService(session)
    overview = await service.get_tenant_users_overview(tenant_id)
    if not overview:
        raise ERPException(status_code=404, detail="Tenant bulunamadı.")
    return APIResponse(data=overview.model_dump(mode="json"))


@router.patch(
    "/{tenant_id}",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def update_tenant_status(
    tenant_id: uuid.UUID,
    body: TenantStatusUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = TenantService(session)
    if (
        body.is_active is None
        and body.primary_user_is_superuser is None
        and body.primary_user_permissions is None
    ):
        raise ERPException(status_code=400, detail="Güncellenecek alan bulunamadı.")

    try:
        tenant = await service.update_tenant(
            tenant_id,
            is_active=body.is_active,
            primary_user_is_superuser=body.primary_user_is_superuser,
            primary_user_permissions=body.primary_user_permissions,
        )
    except ValueError as exc:
        raise ERPException(status_code=400, detail=str(exc)) from exc
    if not tenant:
        raise ERPException(status_code=404, detail="Tenant bulunamadı.")
    if body.primary_user_is_superuser is not None or body.primary_user_permissions is not None:
        message = "Şirket kullanıcısının erişimleri güncellendi."
    else:
        message = (
            "Şirket ve bağlı kullanıcıları aktife alındı."
            if body.is_active
            else "Şirket ve bağlı kullanıcıları pasife alındı."
        )
    return APIResponse(
        message=message,
        data=TenantResponse.model_validate(tenant).model_dump(mode="json"),
    )


@router.get("/current-summary", response_model=APIResponse)
async def get_current_tenant_summary(
    request: Request,
    session: AsyncSession = Depends(get_db_session),
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    service = TenantService(session)
    summary = await service.get_tenant_current_summary(uuid.UUID(request.state.tenant_id))
    if not summary:
        raise ERPException(status_code=404, detail="Tenant bulunamadı.")

    return APIResponse(
        data=TenantCurrentSummary.model_validate(summary).model_dump(mode="json"),
    )
