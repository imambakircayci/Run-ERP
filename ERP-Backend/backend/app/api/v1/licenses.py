import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.core.exceptions import ForbiddenError
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.license import (
    LicenseActivationRequestCreate,
    LicenseRenewalPreviewRequest,
    LicenseRenewalStartRequest,
    SeatChangeDecreaseRequest,
    SeatChangePreviewRequest,
    SeatChangeStartRequest,
)
from app.services.tenant_license_service import TenantLicenseService

router = APIRouter()


def _ensure_primary_admin(current_user: User) -> None:
    if not current_user.is_primary_admin and not current_user.is_superuser:
        raise ForbiddenError("Bu ekran sadece şirket yöneticisi içindir.")


@router.get("/current", response_model=APIResponse)
async def get_current_license_state(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    _ensure_primary_admin(current_user)
    data = await TenantLicenseService(session).get_current_state(
        tenant_id=uuid.UUID(request.state.tenant_id),
        user_id=current_user.id,
        schema_name=request.state.schema_name,
    )
    return APIResponse(data=data.model_dump(mode="json"))


@router.post("/start", response_model=APIResponse)
async def start_company_license(
    body: LicenseActivationRequestCreate,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    _ensure_primary_admin(current_user)
    data = await TenantLicenseService(session).start_license(
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
        user_id=current_user.id,
        body=body,
    )
    return APIResponse(
        message="Lisans baslatma islemi kaydedildi.",
        data=data.model_dump(mode="json"),
    )


@router.post("/renewal/preview", response_model=APIResponse)
async def preview_license_renewal(
    body: LicenseRenewalPreviewRequest,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    _ensure_primary_admin(current_user)
    data = await TenantLicenseService(session).preview_license_renewal(
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
        body=body,
    )
    return APIResponse(data=data.model_dump(mode="json"))


@router.post("/renewal/start", response_model=APIResponse)
async def start_license_renewal(
    body: LicenseRenewalStartRequest,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    _ensure_primary_admin(current_user)
    data = await TenantLicenseService(session).start_license_renewal(
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
        user_id=current_user.id,
        body=body,
    )
    return APIResponse(
        message="Lisans yenileme talebi kaydedildi.",
        data=data.model_dump(mode="json"),
    )


@router.post("/seat-change/preview", response_model=APIResponse)
async def preview_seat_change(
    body: SeatChangePreviewRequest,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    _ensure_primary_admin(current_user)
    data = await TenantLicenseService(session).preview_seat_change(
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
        body=body,
    )
    return APIResponse(data=data.model_dump(mode="json"))


@router.post("/seat-change/start", response_model=APIResponse)
async def start_seat_change(
    body: SeatChangeStartRequest,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    _ensure_primary_admin(current_user)
    data = await TenantLicenseService(session).start_seat_change(
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
        user_id=current_user.id,
        body=body,
    )
    return APIResponse(
        message="Kullanıcı miktarı artışı talebi kaydedildi.",
        data=data.model_dump(mode="json"),
    )


@router.post("/seat-change/decrease", response_model=APIResponse)
async def apply_seat_decrease(
    body: SeatChangeDecreaseRequest,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    _ensure_primary_admin(current_user)
    data = await TenantLicenseService(session).apply_seat_decrease(
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
        user_id=current_user.id,
        body=body,
    )
    return APIResponse(
        message="Kullanıcı miktarı güncellendi.",
        data=data.model_dump(mode="json"),
    )
