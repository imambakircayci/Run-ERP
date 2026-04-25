import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.procurement_workspace import ProcurementWorkspaceSummary
from app.schemas.requirements_planning import RequirementsPlanningResponse
from app.services.procurement_workspace_service import ProcurementWorkspaceService
from app.services.requirements_planning_service import RequirementsPlanningService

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


@router.get("/requirements-planning", response_model=APIResponse)
async def procurement_requirements_planning(
    warehouse_id: uuid.UUID | None = Query(None, description="Depo süzümü; boşsa tüm depolar"),
    only_shortage: bool = Query(False, description="Yalnızca kritik / minimum altı veya öneri > 0"),
    q: str | None = Query(None, max_length=120, description="Malzeme kodu veya ad"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = RequirementsPlanningService(session)
    data = await svc.build(
        warehouse_id=warehouse_id,
        only_shortage=only_shortage,
        q=q,
        skip=skip,
        limit=limit,
    )
    payload = RequirementsPlanningResponse.model_validate(data)
    return APIResponse(data=payload.model_dump(mode="json"))
