"""Çek (cek) modülü — alınan/verilen çeklerin yaşam döngüsü.

Endpoints
---------
GET    /checks                         → liste (filtreler: type, status, partner_id, due_before/after)
GET    /checks/{id}                    → detay
POST   /checks                         → yeni çek (status portföy ile başlar)
PATCH  /checks/{id}                    → alan güncelleme (status hariç; kapanmış çek üstünde çalışmaz)
POST   /checks/{id}/deposit            → portföy → ibraz
POST   /checks/{id}/collect            → ibraz → tahsil
POST   /checks/{id}/bounce             → ibraz → karşılıksız
POST   /checks/{id}/endorse            → portföy → ciro (yalnız 'alinan')
GET    /checks/summary                 → dashboard için tutar toplamları
"""

import uuid
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.check import (
    CheckBounce,
    CheckCollect,
    CheckCreate,
    CheckDeposit,
    CheckEndorse,
    CheckPatch,
    CheckResponse,
)
from app.schemas.common import APIResponse
from app.services.check_service import CheckService

router = APIRouter()


def _to_dict(row) -> dict:
    return CheckResponse.model_validate(row).model_dump(mode="json")


@router.get("", response_model=APIResponse)
async def list_checks(
    type_: str | None = Query(None, alias="type", description="alinan | verilen"),
    status: str | None = Query(None, description="portfoy | ibrazda | tahsil | karsiliksiz | ciro"),
    partner_id: uuid.UUID | None = Query(None),
    due_before: date | None = Query(None, description="due_date ≤ X (YYYY-MM-DD)"),
    due_after: date | None = Query(None, description="due_date ≥ X (YYYY-MM-DD)"),
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    rows = await CheckService(session).list_checks(
        type_=type_,
        status=status,
        partner_id=partner_id,
        due_before=due_before,
        due_after=due_after,
    )
    return APIResponse(data=[_to_dict(r) for r in rows])


@router.get("/summary", response_model=APIResponse)
async def checks_summary(
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    """Dashboard KPI'ları: portföy, ibrazda, karşılıksız tutarları + sayıları."""
    rows = await CheckService(session).list_checks()

    def _agg(predicate) -> dict:
        sel = [r for r in rows if predicate(r)]
        total = sum((Decimal(str(r.amount)) for r in sel), Decimal("0"))
        return {"count": len(sel), "total": str(total)}

    return APIResponse(
        data={
            "portfoy": _agg(lambda r: r.status == "portfoy"),
            "ibrazda": _agg(lambda r: r.status == "ibrazda"),
            "tahsil": _agg(lambda r: r.status == "tahsil"),
            "karsiliksiz": _agg(lambda r: r.status == "karsiliksiz"),
            "ciro": _agg(lambda r: r.status == "ciro"),
            "vadesi_yaklasan": _agg(
                lambda r: r.status in ("portfoy", "ibrazda"),
            ),
        },
    )


@router.get("/{check_id}", response_model=APIResponse)
async def get_check(
    check_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    row = await CheckService(session).get_check(check_id)
    if row is None:
        raise ERPException(status_code=404, detail="Çek bulunamadı.")
    return APIResponse(data=_to_dict(row))


@router.post("", response_model=APIResponse)
async def create_check(
    body: CheckCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await CheckService(session).create_check(body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Çek oluşturuldu.", data=_to_dict(row))


@router.patch("/{check_id}", response_model=APIResponse)
async def patch_check(
    check_id: uuid.UUID,
    body: CheckPatch,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await CheckService(session).patch_check(check_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Çek güncellendi.", data=_to_dict(row))


@router.post("/{check_id}/deposit", response_model=APIResponse)
async def deposit_check(
    check_id: uuid.UUID,
    body: CheckDeposit,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await CheckService(session).deposit(check_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Çek bankaya ibraz edildi.", data=_to_dict(row))


@router.post("/{check_id}/collect", response_model=APIResponse)
async def collect_check(
    check_id: uuid.UUID,
    body: CheckCollect,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await CheckService(session).collect(check_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Çek tahsil edildi.", data=_to_dict(row))


@router.post("/{check_id}/bounce", response_model=APIResponse)
async def bounce_check(
    check_id: uuid.UUID,
    body: CheckBounce,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await CheckService(session).bounce(check_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Çek karşılıksız olarak işaretlendi.", data=_to_dict(row))


@router.post("/{check_id}/endorse", response_model=APIResponse)
async def endorse_check(
    check_id: uuid.UUID,
    body: CheckEndorse,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    try:
        row = await CheckService(session).endorse(check_id, body)
    except ValueError as e:
        raise ERPException(status_code=400, detail=str(e)) from e
    return APIResponse(message="Çek ciro edildi.", data=_to_dict(row))
