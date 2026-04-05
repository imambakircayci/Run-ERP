from pydantic import BaseModel
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import verify_system_api_key
from app.core.security import create_access_token
from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.schemas.partner_code_setting import PartnerCodeSettingsUpdateRequest
from app.schemas.tenant import TenantCreate, TenantResponse
from app.services.partner_code_setting_service import PartnerCodeSettingService
from app.services.tenant_service import TenantService

router = APIRouter()


class AdminLoginRequest(BaseModel):
    system_key: str


@router.post("/login", response_model=APIResponse)
async def admin_login(body: AdminLoginRequest) -> APIResponse:
    """System API Key ile admin girişi. Doğruysa admin JWT döndürür."""
    from app.core.config import get_settings
    settings = get_settings()

    if body.system_key != settings.SYSTEM_API_KEY:
        from app.core.exceptions import SystemAPIKeyError
        raise SystemAPIKeyError()

    token = create_access_token(
        payload={"sub": "system-admin", "role": "admin"},
    )
    return APIResponse(
        message="Admin girişi başarılı.",
        data={"access_token": token, "token_type": "bearer"},
    )


@router.post(
    "/tenants",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def admin_create_tenant(
    body: TenantCreate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Admin panelinden tenant oluşturur. System API Key gerektirir."""
    service = TenantService(session)
    tenant = await service.create_tenant(body)
    return APIResponse(
        message="Tenant başarıyla oluşturuldu.",
        data=TenantResponse.model_validate(tenant).model_dump(mode="json"),
    )


@router.get(
    "/partner-code-settings",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def list_partner_code_settings(
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    rows = await PartnerCodeSettingService(session).list_settings()
    return APIResponse(data=[row.model_dump(mode="json") for row in rows])


@router.put(
    "/partner-code-settings",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def save_partner_code_settings(
    body: PartnerCodeSettingsUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    rows = await PartnerCodeSettingService(session).save_settings(body.items)
    return APIResponse(
        message="Partner kodu uyarlamaları güncellendi.",
        data=[row.model_dump(mode="json") for row in rows],
    )
