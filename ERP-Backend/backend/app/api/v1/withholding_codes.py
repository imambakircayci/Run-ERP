"""Tevkifat kodu API endpoint'leri."""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session, require_permission
from app.core.exceptions import ERPException
from app.core.permissions import MATERIAL_UPDATE, MATERIAL_VIEW
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.withholding_code import WithholdingCodePatch
from app.services.withholding_code_service import WithholdingCodeService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_withholding_codes(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_VIEW)),
) -> APIResponse:
    svc = WithholdingCodeService(session)
    codes = await svc.list_codes()
    return APIResponse(data=[c.model_dump() for c in codes])


@router.patch("/{code}", response_model=APIResponse)
async def patch_withholding_code(
    code: str,
    body: WithholdingCodePatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(require_permission(MATERIAL_UPDATE)),
) -> APIResponse:
    svc = WithholdingCodeService(session)
    result = await svc.set_enabled(code, body.is_enabled)
    if result is None:
        raise ERPException(status_code=404, detail="Tevkifat kodu bulunamadı.")
    return APIResponse(
        message="Tevkifat kodu güncellendi.",
        data=result.model_dump(),
    )
