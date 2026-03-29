from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import verify_system_api_key
from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.tenant import TenantCreate, TenantListItem, TenantResponse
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
    tenants = await service.list_tenants()
    return APIResponse(
        data=[TenantListItem.model_validate(t).model_dump(mode="json") for t in tenants],
    )
