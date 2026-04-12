from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.permissions import MATERIAL_VIEW
from app.core.turkey_vat_rates import TURKEY_KDV_RATE_OPTIONS
from app.models.user import User
from app.schemas.common import APIResponse

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_turkey_vat_rates(
    _session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    data = [
        {"rate_percent": str(opt.rate_percent), "label": opt.label}
        for opt in TURKEY_KDV_RATE_OPTIONS
    ]
    return APIResponse(data=data)
