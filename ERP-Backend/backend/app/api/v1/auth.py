import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.exceptions import TenantAccessDeniedError, TenantNotFoundError
from app.db.session import get_db_session
from app.repositories.tenant_repository import TenantRepository
from app.schemas.auth import LoginRequest, RefreshTokenRequest
from app.schemas.common import APIResponse
from app.services.auth_service import AuthService
from app.services.login_tenant_resolution_service import LoginTenantResolutionService

router = APIRouter()


@router.post("/login", response_model=APIResponse)
async def login(
    body: LoginRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    resolver = LoginTenantResolutionService(session)
    tenant = await resolver.resolve_tenant_for_email(str(body.email))

    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise TenantAccessDeniedError()

    await session.execute(
        text(f'SET search_path TO "{tenant.schema_name}", public'),
    )

    service = AuthService(session, tenant.id)
    tokens = await service.login(body.email, body.password)
    return APIResponse(
        message="Giriş başarılı.",
        data=tokens.model_dump(),
    )


@router.post("/refresh", response_model=APIResponse)
async def refresh_token(
    body: RefreshTokenRequest,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    tenant_id_str = AuthService.extract_tenant_id_from_refresh(body.refresh_token)
    tenant = await TenantRepository(session).get_by_id(uuid.UUID(tenant_id_str))
    if not tenant or not tenant.is_active:
        raise TenantNotFoundError()

    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise TenantAccessDeniedError()

    await session.execute(
        text(f'SET search_path TO "{tenant.schema_name}", public'),
    )

    service = AuthService(session, tenant.id)
    tokens = await service.refresh(body.refresh_token)
    return APIResponse(
        message="Token yenilendi.",
        data=tokens.model_dump(),
    )
