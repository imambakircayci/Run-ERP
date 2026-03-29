import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_tenant_session
from app.schemas.auth import LoginRequest, RefreshTokenRequest, TokenResponse
from app.schemas.common import APIResponse
from app.services.auth_service import AuthService

router = APIRouter()


@router.post("/login", response_model=APIResponse)
async def login(
    request: Request,
    body: LoginRequest,
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    tenant_id = uuid.UUID(request.state.tenant_id)
    service = AuthService(session, tenant_id)
    tokens = await service.login(body.email, body.password)
    return APIResponse(
        message="Giriş başarılı.",
        data=tokens.model_dump(),
    )


@router.post("/refresh", response_model=APIResponse)
async def refresh_token(
    request: Request,
    body: RefreshTokenRequest,
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    tenant_id = uuid.UUID(request.state.tenant_id)
    service = AuthService(session, tenant_id)
    tokens = await service.refresh(body.refresh_token)
    return APIResponse(
        message="Token yenilendi.",
        data=tokens.model_dump(),
    )
