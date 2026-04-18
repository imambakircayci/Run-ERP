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
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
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
from app.core.permissions import normalize_permissions
from app.core.security import decode_token
from app.db.session import get_db_session
from app.models.tenant import Tenant
from app.models.user import User
from app.services.bom_service import BomService
from app.services.purchase_receipt_service import PurchaseReceiptService
from app.services.stock_service import StockService
from app.services.tenant_license_service import TenantLicenseService
from app.services.tenant_stock_settings_service import TenantStockSettingsService
from app.services.warehouse_service import WarehouseService

_settings = get_settings()
_bearer_scheme = HTTPBearer()
_PASSWORD_SETUP_ALLOWED_PATHS = {
    "/api/v1/users/me",
    "/api/v1/users/me/change-password",
}
_EMAIL_VERIFICATION_ALLOWED_PATHS = {
    "/api/v1/users/me",
    "/api/v1/users/me/send-email-verification",
    "/api/v1/users/me/verify-email",
    "/api/v1/users/me/email-change/send-verification",
    "/api/v1/users/me/email-change/confirm",
}


async def get_tenant_session(
    request: Request,
    x_tenant_id: str = Header(..., description="Tenant UUID"),
    session: AsyncSession = Depends(get_db_session),
) -> AsyncGenerator[AsyncSession, None]:
    """Header'daki X-Tenant-ID'yi doğrular ve session'ın search_path'ini ayarlar."""
    try:
        tenant_id = uuid.UUID(x_tenant_id)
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
    request.state.stock_multi_warehouse_enabled = bool(
        getattr(tenant, "stock_multi_warehouse_enabled", False),
    )

    yield session


def get_tenant_uuid(request: Request) -> uuid.UUID:
    return uuid.UUID(request.state.tenant_id)


def get_stock_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> StockService:
    return StockService(session, tenant_id=get_tenant_uuid(request))


def get_bom_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> BomService:
    return BomService(session, tenant_id=get_tenant_uuid(request))


def get_purchase_receipt_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> PurchaseReceiptService:
    return PurchaseReceiptService(session, tenant_id=get_tenant_uuid(request))


def get_warehouse_service(
    session: AsyncSession = Depends(get_tenant_session),
) -> WarehouseService:
    return WarehouseService(session)


def get_tenant_stock_settings_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> TenantStockSettingsService:
    return TenantStockSettingsService(session, tenant_id=get_tenant_uuid(request))


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(_bearer_scheme),
    session: AsyncSession = Depends(get_tenant_session),
) -> User:
    """Bearer token'ı çözer, tenant eşleşmesini kontrol eder, kullanıcıyı döndürür."""
    token = credentials.credentials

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
    token_email = payload.get("email")
    if not token_email or normalize_email(token_email) != normalize_email(user.email):
        raise TokenInvalidError()

    path = request.url.path
    if user.must_change_password and path not in _PASSWORD_SETUP_ALLOWED_PATHS:
        raise ForbiddenError("Devam etmek için önce şifrenizi değiştirmeniz gerekiyor.")
    if (
        not user.must_change_password
        and not user.email_verified
        and path not in _EMAIL_VERIFICATION_ALLOWED_PATHS
    ):
        raise ForbiddenError("Devam etmek için e-posta adresinizi doğrulamanız gerekiyor.")

    return user


async def require_superuser(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.is_superuser:
        raise ForbiddenError("Bu işlem sadece yöneticiler içindir.")
    return current_user


def has_permission(user: User, permission: str, entitled_permissions: set[str] | None = None) -> bool:
    if entitled_permissions is not None and permission not in entitled_permissions:
        return False
    if user.is_superuser or user.is_primary_admin:
        return True
    return permission in normalize_permissions(user.permissions)


def require_permission(permission: str):
    async def dependency(
        request: Request,
        session: AsyncSession = Depends(get_tenant_session),
        current_user: User = Depends(get_current_user),
    ) -> User:
        entitlements = await TenantLicenseService(session).get_entitled_permissions_for_user(
            tenant_id=uuid.UUID(request.state.tenant_id),
            schema_name=request.state.schema_name,
            user_id=current_user.id,
        )
        if not has_permission(current_user, permission, set(entitlements)):
            raise ForbiddenError("Bu işlem için yetkiniz yok.")
        return current_user

    return dependency


def require_any_permission(*permissions: str):
    """Verilen yetkilerden en az biri yeterli (lisans kapsamı + kullanıcı izinleri)."""

    if not permissions:
        raise ValueError("require_any_permission en az bir izin anahtarı bekler.")

    async def dependency(
        request: Request,
        session: AsyncSession = Depends(get_tenant_session),
        current_user: User = Depends(get_current_user),
    ) -> User:
        entitlements = await TenantLicenseService(session).get_entitled_permissions_for_user(
            tenant_id=uuid.UUID(request.state.tenant_id),
            schema_name=request.state.schema_name,
            user_id=current_user.id,
        )
        ent_set = set(entitlements)
        for p in permissions:
            if has_permission(current_user, p, ent_set):
                return current_user
        raise ForbiddenError("Bu işlem için yetkiniz yok.")

    return dependency


def require_all_permissions(*permissions: str):
    """Verilen yetkilerin hepsi gerekli (lisans kapsamı + kullanıcı izinleri)."""

    if not permissions:
        raise ValueError("require_all_permissions en az bir izin anahtarı bekler.")

    async def dependency(
        request: Request,
        session: AsyncSession = Depends(get_tenant_session),
        current_user: User = Depends(get_current_user),
    ) -> User:
        entitlements = await TenantLicenseService(session).get_entitled_permissions_for_user(
            tenant_id=uuid.UUID(request.state.tenant_id),
            schema_name=request.state.schema_name,
            user_id=current_user.id,
        )
        ent_set = set(entitlements)
        for p in permissions:
            if not has_permission(current_user, p, ent_set):
                raise ForbiddenError("Bu işlem için yetkiniz yok.")
        return current_user

    return dependency


async def verify_system_api_key(
    x_system_api_key: str = Header(..., alias="X-System-API-Key"),
) -> None:
    """Tenant oluşturma gibi sistem seviyesi işlemler için API key kontrolü."""
    if x_system_api_key != _settings.SYSTEM_API_KEY:
        raise SystemAPIKeyError()
