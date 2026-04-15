from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.permissions import SALES_SETTINGS_MANAGE
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.sales import SalesSettingsPatch, SalesSettingsResponse
from app.services.sales_settings_service import SalesSettingsService

router = APIRouter()


def _to_response(row) -> dict:
    return SalesSettingsResponse.model_validate(row).model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def get_sales_settings(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(SALES_SETTINGS_MANAGE)),
) -> APIResponse:
    svc = SalesSettingsService(session)
    row = await svc.get_or_create_defaults()
    return APIResponse(data=_to_response(row))


@router.patch("", response_model=APIResponse)
async def patch_sales_settings(
    body: SalesSettingsPatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(SALES_SETTINGS_MANAGE)),
) -> APIResponse:
    svc = SalesSettingsService(session)
    row = await svc.patch(body)
    return APIResponse(message="Satış ayarları güncellendi.", data=_to_response(row))
