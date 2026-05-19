from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.procurement_workspace import ProcurementWorkspaceSummary
from app.services.procurement_workspace_service import ProcurementWorkspaceService

router = APIRouter()


@router.get("/summary", response_model=APIResponse)
async def procurement_workspace_summary(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = ProcurementWorkspaceService(session)
    data = await svc.summary()
    payload = ProcurementWorkspaceSummary.model_validate(data)
    return APIResponse(data=payload.model_dump(mode="json"))
