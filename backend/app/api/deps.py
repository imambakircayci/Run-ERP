"""FastAPI dependency'leri.

- get_db_session         : Public şemasına erişen ham oturum.
- get_tenant_session     : X-Tenant-ID header'ına göre search_path ayarlanmış oturum.
- get_current_user       : JWT token doğrulama + kullanıcı çözümleme.
- verify_system_api_key  : Tenant yönetim endpoint'leri için sistem anahtarı kontrolü.
"""

import uuid
from collections.abc import AsyncGenerator

import jwt
from fastapi import Depends, Header, Request
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.exceptions import (
    ForbiddenError,
    InvalidCredentialsError,
    SystemAPIKeyError,
    TenantAccessDeniedError,
    TenantHeaderMissingError,
    TenantNotFoundError,
    TokenExpiredError,
    TokenInvalidError,
)
from app.core.security import decode_token
from app.db.session import get_db_session
from app.models.tenant import Tenant
from app.models.user import User

_settings = get_settings()


async def get_tenant_session(
    request: Request,
    session: AsyncSession = Depends(get_db_session),
) -> AsyncGenerator[AsyncSession, None]:
    """Header'daki X-Tenant-ID'yi doğrular ve session'ın search_path'ini ayarlar."""
    tenant_id_raw = request.headers.get("X-Tenant-ID")
    if not tenant_id_raw:
        raise TenantHeaderMissingError()

    try:
        tenant_id = uuid.UUID(tenant_id_raw)
    except ValueError:
        raise TenantNotFoundError()

    stmt = select(Tenant).where(Tenant.id == tenant_id, Tenant.is_active.is_(True))
    result = await session.execute(stmt)
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise TenantNotFoundError()

    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise TenantAccessDeniedError()

    await session.execute(
        text(f'SET search_path TO "{tenant.schema_name}", public'),
    )

    request.state.tenant_id = str(tenant.id)
    request.state.schema_name = tenant.schema_name

    yield session


async def get_current_user(
    request: Request,
    authorization: str = Header(..., alias="Authorization"),
    session: AsyncSession = Depends(get_tenant_session),
) -> User:
    """Bearer token'ı çözer, tenant eşleşmesini kontrol eder, kullanıcıyı döndürür."""
    if not authorization.startswith("Bearer "):
        raise TokenInvalidError()

    token = authorization[7:]

    try:
        payload = decode_token(token)
    except jwt.ExpiredSignatureError:
        raise TokenExpiredError()
    except jwt.PyJWTError:
        raise TokenInvalidError()

    if payload.get("type") != "access":
        raise TokenInvalidError()

    token_tenant_id = payload.get("tenant_id")
    header_tenant_id = getattr(request.state, "tenant_id", None)
    if token_tenant_id != header_tenant_id:
        raise TenantAccessDeniedError()

    try:
        user_id = uuid.UUID(payload["sub"])
    except (KeyError, ValueError):
        raise TokenInvalidError()

    user = await session.get(User, user_id)
    if not user or not user.is_active:
        raise InvalidCredentialsError()

    return user


async def require_superuser(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.is_superuser:
        raise ForbiddenError("Bu işlem sadece yöneticiler içindir.")
    return current_user


async def verify_system_api_key(
    x_system_api_key: str = Header(..., alias="X-System-API-Key"),
) -> None:
    """Tenant oluşturma gibi sistem seviyesi işlemler için API key kontrolü."""
    if x_system_api_key != _settings.SYSTEM_API_KEY:
        raise SystemAPIKeyError()
