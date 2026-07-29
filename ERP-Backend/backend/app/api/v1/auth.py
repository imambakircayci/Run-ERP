import uuid

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth_cookies import (
    clear_refresh_cookie,
    finalize_token_response,
    read_refresh_token,
)
from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
from app.core.exceptions import (
    AmbiguousEmailTenantError,
    InvalidCredentialsError,
    TenantAccessDeniedError,
    TenantNotFoundError,
)
from app.db.session import get_db_session
from app.repositories.tenant_repository import TenantRepository
from app.schemas.auth import LoginRequest, LogoutRequest, RefreshTokenRequest
from app.schemas.common import APIResponse
from app.schemas.security import (
    ForgotPasswordRequest,
    ResetPasswordRequest,
    ValidatePasswordResetTokenRequest,
)
from app.api.deps import get_current_user
from app.models.user import User
from app.services.auth_service import AuthService
from app.services.login_tenant_resolution_service import LoginTenantResolutionService
from app.services.security_service import SecurityService
from app.services.login_rate_limiter import check_ip_rate_limit, check_email_lockout

router = APIRouter()


async def _set_tenant_search_path_for_email(session: AsyncSession, email: str) -> None:
    resolver = LoginTenantResolutionService(session)
    tenant = await resolver.resolve_tenant_for_email(email)

    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise TenantAccessDeniedError()

    await session.execute(
        text(f'SET search_path TO "{tenant.schema_name}", public'),
    )


@router.post("/login", response_model=APIResponse)
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    # Denetim kaydına DENENEN e-postayı bırak (parola asla saklanmaz; giriş uçlarının
    # gövdesi hiç kaydedilmez). "Kullanıcı giriş yapamıyor" destek vakasında hangi
    # e-postanın denendiği tek ipucudur. Bkz. middlewares/activity_audit._merge_login_context
    request.state.attempted_email = str(body.email)[:255]

    # IP bazlı rate limit kontrolü
    client_ip = request.headers.get("X-Real-IP") or (
        request.client.host if request.client else "unknown"
    )
    await check_ip_rate_limit(client_ip)

    resolver = LoginTenantResolutionService(session)
    tenant = await resolver.resolve_tenant_for_email(str(body.email))

    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise TenantAccessDeniedError()

    # Email bazlı geçici kilit kontrolü
    normalized_email = normalize_email(str(body.email))
    is_temp_locked, remaining = await check_email_lockout(
        normalized_email, tenant.schema_name,
    )
    if is_temp_locked:
        from app.core.exceptions import AccountLockedError
        raise AccountLockedError(
            detail=f"Çok fazla başarısız deneme. {remaining} saniye sonra tekrar deneyin.",
            retry_after=remaining,
        )

    await session.execute(
        text(f'SET search_path TO "{tenant.schema_name}", public'),
    )

    service = AuthService(session, tenant.id, tenant.schema_name)
    tokens = await service.login(body.email, body.password)
    return APIResponse(
        message="Giriş başarılı.",
        data=finalize_token_response(request, response, tokens),
    )


@router.post("/refresh", response_model=APIResponse)
async def refresh_token(
    request: Request,
    response: Response,
    body: RefreshTokenRequest | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    # Refresh önce HttpOnly cookie'den, yoksa gövdeden okunur (web/mobil taşıma — Aşama 4).
    refresh = read_refresh_token(request, body.refresh_token if body else None)
    if not refresh:
        raise TenantNotFoundError()

    tenant_id_str = AuthService.extract_tenant_id_from_refresh(refresh)
    tenant = await TenantRepository(session).get_by_id(uuid.UUID(tenant_id_str))
    if not tenant or not tenant.is_active:
        raise TenantNotFoundError()

    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise TenantAccessDeniedError()

    await session.execute(
        text(f'SET search_path TO "{tenant.schema_name}", public'),
    )

    service = AuthService(session, tenant.id, tenant.schema_name)
    tokens = await service.refresh(refresh)
    return APIResponse(
        message="Token yenilendi.",
        data=finalize_token_response(request, response, tokens),
    )


@router.post("/forgot-password", response_model=APIResponse)
async def forgot_password(
    body: ForgotPasswordRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    # IP bazlı rate limit kontrolü
    client_ip = request.headers.get("X-Real-IP") or (
        request.client.host if request.client else "unknown"
    )
    await check_ip_rate_limit(client_ip)

    try:
        await _set_tenant_search_path_for_email(session, str(body.email))
        await SecurityService(session).send_password_reset(str(body.email))
    except (InvalidCredentialsError, AmbiguousEmailTenantError):
        pass

    return APIResponse(
        message="E-posta adresi kayıtlıysa şifre yenileme kodu gönderildi.",
    )


@router.post("/validate-reset-token", response_model=APIResponse)
async def validate_reset_token(
    body: ValidatePasswordResetTokenRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    await _set_tenant_search_path_for_email(session, str(body.email))
    await SecurityService(session).validate_password_reset_token(
        email=str(body.email),
        token=body.token.strip(),
    )
    return APIResponse(message="Kod doğrulandı.")


@router.post("/reset-password", response_model=APIResponse)
async def reset_password(
    body: ResetPasswordRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    normalized_email = normalize_email(str(body.email))
    await _set_tenant_search_path_for_email(session, normalized_email)
    await SecurityService(session).reset_password(
        email=normalized_email,
        token=body.token.strip(),
        new_password=body.new_password,
    )
    return APIResponse(message="Şifreniz güncellendi.")


@router.post("/logout", response_model=APIResponse)
async def logout(
    request: Request,
    response: Response,
    body: LogoutRequest | None = None,
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Access + refresh token'ının jti'sini denylist'e yazarak sunucuda iptal eder.

    Refresh önce HttpOnly cookie'den, yoksa gövdeden alınır; web'de cookie de temizlenir.
    İstemci token'ları yerelde de silmelidir (bkz. docs/guvenlik/jwt-mimari-gelistirme.md Aşama 1/4).
    """
    access_payload = getattr(request.state, "access_payload", {}) or {}
    refresh = read_refresh_token(request, body.refresh_token if body else None)
    await AuthService.logout(access_payload, refresh)
    clear_refresh_cookie(response)
    return APIResponse(message="Çıkış kaydedildi.")
