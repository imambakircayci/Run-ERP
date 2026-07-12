from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.procurement_workspace import ProcurementWorkspaceSummary
from app.services.procurement_report_service import ProcurementReportService
from app.services.procurement_workspace_service import ProcurementWorkspaceService

router = APIRouter()


def _period_start(period: str) -> date | None:
    now = datetime.now()
    p = (period or "ytd").lower()
    if p == "all":
        return None
    if p == "week":
        return (now - timedelta(days=7)).date()
    if p == "month":
        return date(now.year, now.month, 1)
    if p == "q":
        return date(now.year, ((now.month - 1) // 3) * 3 + 1, 1)
    if p == "y":
        return (now - timedelta(days=365)).date()
    return date(now.year, 1, 1)  # ytd


@router.get("/report", response_model=APIResponse)
async def procurement_report(
    period: str = Query("ytd"),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Satınalma raporu — uçtan uca yaşam döngüsü + açık kalemler + e-Fatura eşleştirme."""
    svc = ProcurementReportService(session)
    data = await svc.report(date_from=_period_start(period))
    return APIResponse(data={"period": period, **data})


@router.get("/summary", response_model=APIResponse)
async def procurement_workspace_summary(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    svc = ProcurementWorkspaceService(session)
    data = await svc.summary()
    payload = ProcurementWorkspaceSummary.model_validate(data)
    return APIResponse(data=payload.model_dump(mode="json"))
