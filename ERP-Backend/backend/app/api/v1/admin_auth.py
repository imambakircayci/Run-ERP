"""Admin kimlik doğrulama uçları (C1 Aşama 2).

Akış: login (parola) → enroll (ilk kurulum: TOTP QR) ya da mfa (TOTP) → access/refresh JWT.
Ayrıca refresh (rotation) ve logout (jti iptali). Bkz. docs/guvenlik/admin-auth-tasarim.md
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_admin_access_payload, get_admin_principal
from app.core.auth.principal import Principal
from app.db.session import get_db_session
from app.schemas.admin_auth import (
    AdminEnrollConfirmRequest,
    AdminEnrollStartRequest,
    AdminLoginRequest,
    AdminLogoutRequest,
    AdminMfaRequest,
    AdminRefreshRequest,
    AdminStepUpRequest,
)
from app.schemas.common import APIResponse
from app.services.platform_admin_service import PlatformAdminService

router = APIRouter()


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64] or None
    return request.client.host if request.client else None


@router.post("/login", response_model=APIResponse)
async def admin_login(
    body: AdminLoginRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    # Denenen e-posta denetim kaydına düşsün (parola değil) — bkz. auth.login.
    request.state.attempted_email = str(body.email)[:255]
    service = PlatformAdminService(session)
    result = await service.login(str(body.email), body.password, _client_ip(request))
    # status: 'mfa_required' | 'enrollment_required'
    return APIResponse(message="Kimlik doğrulandı; ikinci adım gerekli.", data=result)


@router.post("/enroll/start", response_model=APIResponse)
async def admin_enroll_start(
    body: AdminEnrollStartRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = PlatformAdminService(session)
    data = await service.enroll_start(body.challenge_token)
    return APIResponse(message="Authenticator kurulumu başlatıldı.", data=data)


@router.post("/enroll/confirm", response_model=APIResponse)
async def admin_enroll_confirm(
    body: AdminEnrollConfirmRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = PlatformAdminService(session)
    data = await service.enroll_confirm(
        body.challenge_token, body.code, body.new_password, _client_ip(request),
    )
    return APIResponse(
        message="Kurulum tamamlandı. Yedek kodlarınızı güvenli bir yere kaydedin.",
        data=data,
    )


@router.post("/mfa", response_model=APIResponse)
async def admin_mfa(
    body: AdminMfaRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = PlatformAdminService(session)
    data = await service.verify_mfa(body.challenge_token, body.code, _client_ip(request))
    return APIResponse(message="Giriş başarılı.", data=data)


@router.post("/step-up", response_model=APIResponse)
async def admin_step_up(
    body: AdminStepUpRequest,
    request: Request,
    principal: Principal = Depends(get_admin_principal),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Hassas işlem öncesi yeniden-TOTP. Başarılıysa kısa süre step-up penceresi açılır."""
    service = PlatformAdminService(session)
    await service.step_up(principal.id, body.code, _client_ip(request))
    return APIResponse(message="Ek doğrulama başarılı.")


@router.post("/refresh", response_model=APIResponse)
async def admin_refresh(
    body: AdminRefreshRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = PlatformAdminService(session)
    data = await service.refresh(body.refresh_token)
    return APIResponse(message="Token yenilendi.", data=data)


@router.post("/logout", response_model=APIResponse)
async def admin_logout(
    payload: dict = Depends(get_admin_access_payload),
    body: AdminLogoutRequest | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    service = PlatformAdminService(session)
    await service.logout(payload, body.refresh_token if body else None)
    return APIResponse(message="Çıkış yapıldı.")
