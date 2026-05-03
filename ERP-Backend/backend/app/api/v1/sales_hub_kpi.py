from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.models.user import User
from app.schemas.common import APIResponse
from app.services.sales_hub_kpi_service import SalesHubKpiService

router = APIRouter()


@router.get("/hub/kpi-summary", response_model=APIResponse)
async def get_sales_hub_kpi_summary(
    date_from: date = Query(..., description="Dönem başı (YYYY-MM-DD)"),
    date_to: date = Query(..., description="Dönem sonu (YYYY-MM-DD)"),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    if date_to < date_from:
        raise HTTPException(status_code=400, detail="date_to must be >= date_from")
    svc = SalesHubKpiService(session)
    data = await svc.hub_kpi_summary(date_from=date_from, date_to=date_to)
    return APIResponse(data=data)
