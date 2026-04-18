from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.exchange_rate import ExchangeRateDateResponse, ExchangeRateListQuery
from app.services.tcmb_exchange_rate_service import TcmbExchangeRateService

router = APIRouter()


@router.get("", response_model=APIResponse)
async def list_exchange_rates(
    report_date: date = Query(..., alias="date"),
    currency_code: str | None = Query(default=None, min_length=3, max_length=3),
    max_fallback_days: int = Query(default=7, ge=0, le=14),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    query = ExchangeRateListQuery(
        date=report_date,
        currency_code=currency_code,
        max_fallback_days=max_fallback_days,
    )
    result = await TcmbExchangeRateService(session).get_rates_by_date(
        requested_date=query.date,
        currency_code=query.currency_code,
        max_fallback_days=query.max_fallback_days,
    )
    payload = ExchangeRateDateResponse(
        requested_date=result.requested_date,
        resolved_date=result.resolved_date,
        used_fallback=result.used_fallback,
        rates=result.rates,
    ).model_dump(mode="json")
    return APIResponse(data=payload)
