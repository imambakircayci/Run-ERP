"""FastAPI dependency'leri.

- get_db_session         : Public şemasına erişen ham oturum.
- get_tenant_session     : X-Tenant-ID header'ına göre search_path ayarlanmış oturum.
- get_current_user       : JWT token doğrulama + kullanıcı çözümleme.
- verify_system_api_key  : Tenant yönetim endpoint'leri için sistem anahtarı kontrolü.
"""

import hmac
import uuid
from collections.abc import AsyncGenerator

import jwt
from fastapi import Depends, Header, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import rbac as admin_rbac
from app.core.auth import revocation as admin_revocation
from app.core.auth import step_up as admin_step_up
from app.core.auth import support_tokens
from app.core.auth import tokens as admin_tokens
from app.core.auth.audit import write_audit
from app.core.auth.principal import Principal

from app.core.config import get_settings
from app.core.constants import SCHEMA_NAME_PATTERN, normalize_email
from app.core.exceptions import (
    ERPException,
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
from app.models.activity_log import ACTOR_SUPPORT, ACTOR_USER
from app.models.support_session import SupportSession
from app.models.tenant import Tenant
from app.models.user import User
from app.services.support_session_service import is_session_active
from app.services.bom_service import BomService
from app.services.production_service import ProductionService
from app.services.purchase_receipt_service import PurchaseReceiptService
from app.services.sales_package_service import SalesPackageService
from app.services.stock_service import StockService
from app.services.tenant_stock_settings_service import TenantStockSettingsService
from app.services.warehouse_service import WarehouseService

_settings = get_settings()
_bearer_scheme = HTTPBearer()
_PASSWORD_SETUP_ALLOWED_PATHS = {
    "/api/v1/users/me",
    "/api/v1/users/me/change-password",
    "/api/v1/auth/logout",
}
_EMAIL_VERIFICATION_ALLOWED_PATHS = {
    "/api/v1/users/me",
    "/api/v1/users/me/send-email-verification",
    "/api/v1/users/me/verify-email",
    "/api/v1/users/me/email-change/send-verification",
    "/api/v1/users/me/email-change/confirm",
    "/api/v1/auth/logout",
}


async def commit_session_before_response(
    session: AsyncSession = Depends(get_db_session),
) -> AsyncGenerator[None, None]:
    """İşlem başarılıysa oturumu **yanıt istemciye gönderilmeden ÖNCE** commit eder.

    FastAPI'de ``yield`` bağımlılıklarının teardown'ı varsayılan ("request") scope'ta
    yanıt gönderildikten **SONRA** çalışır (`fastapi_inner_astack`). Bu yüzden
    ``get_db_session``'ın commit'i geç kalıyor; istemci 200 alıp hemen attığı sonraki
    istek henüz commit'lenmemiş satırı göremiyordu → aralıklı read-after-write 404 /
    bayat durum 400'leri.

    Bu bağımlılık router'lara ``scope="function"`` ile eklenir; teardown'ı
    ``function`` scope'ta, yani yanıttan **önce** çalışır ve başarı durumunda commit'i
    erken yapar. ``function`` scope bir ``request`` scope bağımlılığına (``get_db_session``)
    bağlanabildiğinden ``DependencyScopeError`` oluşmaz. Hata durumunda commit atlanır,
    ``get_db_session`` kendi teardown'ında rollback eder; başarıda ise oradaki ikinci
    commit etkisiz (no-op) olur.
    """
    yield
    await session.commit()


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


def get_sales_package_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> SalesPackageService:
    return SalesPackageService(session, tenant_id=get_tenant_uuid(request))


def get_production_service(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
) -> ProductionService:
    return ProductionService(session, tenant_id=get_tenant_uuid(request))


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

    # İki tür kabul edilir: kullanıcının kendi token'ı ve destek oturumu token'ı.
    # Destek token'ı `act` (gerçek aktör = admin) ve `sid` claim'lerini taşır; bu sayede
    # onun adına yapılan her işlem denetim izinde admin'e bağlanır.
    token_type = payload.get("type")
    if token_type not in {"access", support_tokens.TYPE_SUPPORT_ACCESS}:
        raise TokenInvalidError()
    is_support = token_type == support_tokens.TYPE_SUPPORT_ACCESS

    # Sunucu-tarafı iptal (logout / şüpheli oturum). jti taşımayan eski token'lar
    # geçiş döneminde kabul edilir (is_user_revoked None → False).
    if await admin_revocation.is_user_revoked(payload.get("jti")):
        raise TokenInvalidError()

    # Logout'un access jti'sine erişebilmesi için payload'ı request'e iliştir.
    request.state.access_payload = payload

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

    # Oturum çağı: token_version bump'landıysa (şifre değişimi/reset, tüm oturumları kapat,
    # reuse detection) eski token'lar geçersiz. `tv` taşımayan geçiş-öncesi token'lar kabul.
    token_tv = payload.get("tv")
    if token_tv is not None and token_tv != user.token_version:
        raise TokenInvalidError()

    # Aktivite denetimi (activity_audit middleware) aktörü buradan okur. Aşağıdaki
    # şifre/e-posta kapılarından ÖNCE yazılır ki 403 ile dönen istekler de kime ait
    # olduğunu kaydetsin.
    request.state.actor_user_id = str(user.id)
    request.state.actor_email = user.email
    request.state.actor_type = ACTOR_USER

    path = request.url.path

    if is_support:
        await _apply_support_session(request, session, payload, user, path)
        # Şifre/e-posta doğrulama kapıları destek oturumunda UYGULANMAZ: destek zaten
        # çoğu zaman "kullanıcı bu kapıda takıldı" diye çağrılır; kapı destekçiyi de
        # kilitlerse sorunun görüldüğü ekrana ulaşılamaz.
        return user

    if user.must_change_password and path not in _PASSWORD_SETUP_ALLOWED_PATHS:
        raise ForbiddenError("Devam etmek için önce şifrenizi değiştirmeniz gerekiyor.")
    if (
        not user.must_change_password
        and not user.email_verified
        and path not in _EMAIL_VERIFICATION_ALLOWED_PATHS
    ):
        raise ForbiddenError("Devam etmek için e-posta adresinizi doğrulamanız gerekiyor.")

    return user


async def _apply_support_session(
    request: Request,
    session: AsyncSession,
    payload: dict,
    user: User,
    path: str,
) -> None:
    """Destek token'ını DB'deki oturum kaydına karşı doğrular ve bağlamı işaretler.

    Oturum kaydı **tek doğruluk kaynağıdır**: admin "oturumu bitir" dediğinde token'ın
    süresi dolmamış olsa bile erişim aynı anda kesilir.
    """
    session_id = _uuid_or_none(payload.get("sid"))
    if session_id is None:
        # `sid` taşımayan bir support_access token'ı sahtedir; DB'ye hiç gitmeyiz.
        raise TokenInvalidError()

    support_session = await session.get(SupportSession, session_id)
    if support_session is None or not is_session_active(support_session):
        raise TokenInvalidError()

    # Token ile kayıt arasındaki uyumsuzluk (başka kullanıcı/şirket) → geçersiz.
    if (
        support_session.target_user_id != user.id
        or str(support_session.tenant_id) != str(getattr(request.state, "tenant_id", None))
    ):
        raise TenantAccessDeniedError()

    if support_tokens.is_forbidden_for_support(path):
        raise ERPException(
            status_code=403,
            detail=(
                "Bu işlem destek oturumunda yapılamaz. Parola, e-posta ve oturum "
                "yönetimi işlemlerini yalnız kullanıcının kendisi yapabilir."
            ),
            error_code="SUPPORT_ACTION_FORBIDDEN",
        )

    actor = payload.get("act") or {}
    request.state.actor_type = ACTOR_SUPPORT
    request.state.impersonator_id = actor.get("sub")
    request.state.impersonator_email = actor.get("email")
    request.state.support_session_id = str(support_session.id)
    request.state.support_session = support_session


def _uuid_or_none(value: object) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError):
        return None


async def require_superuser(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.is_superuser:
        raise ForbiddenError("Bu işlem sadece yöneticiler içindir.")
    return current_user


async def require_tenant_user_manager(
    current_user: User = Depends(get_current_user),
) -> User:
    """Tenant içi kullanıcı oluşturma: süper kullanıcı veya kayıtla açılan ana yönetici."""
    if current_user.is_superuser or current_user.is_primary_admin:
        return current_user
    raise ForbiddenError(
        "Bu işlem için şirket ana yöneticisi veya yönetici (süper kullanıcı) yetkisi gerekir.",
    )


def _extract_admin_token(request: Request) -> str | None:
    """Admin kimliğini `Authorization: Bearer <jwt>` veya `X-System-API-Key`'ten alır."""
    auth = request.headers.get("authorization")
    if auth and auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    xkey = request.headers.get("x-system-api-key")
    return xkey.strip() if xkey else None


async def _principal_from_admin_token(token: str) -> "Principal | None":
    """Token geçerli bir admin access JWT ise Principal, değilse None."""
    try:
        payload = admin_tokens.decode(token)
    except jwt.PyJWTError:
        return None
    if payload.get("type") != admin_tokens.TYPE_ACCESS:
        return None
    role = payload.get("role")
    if not role or await admin_revocation.is_revoked(payload.get("jti")):
        return None
    return Principal(id=payload.get("sub", ""), role=role, email=payload.get("email"))


async def verify_system_api_key(request: Request) -> "Principal | None":
    """Sistem seviyesi admin uçları için kimlik doğrulama (çift kabul — C1 Aşama 2).

    Kabul edilenler:
      1. Geçerli admin access JWT (yeni akış) → Principal döner, request.state'e yazılır.
      2. ADMIN_ACCEPT_RAW_KEY iken ham SYSTEM_API_KEY (eski akış / break-glass) → None.
    """
    token = _extract_admin_token(request)
    if token:
        principal = await _principal_from_admin_token(token)
        if principal is not None:
            request.state.admin_principal = principal
            return principal
        if _settings.ADMIN_ACCEPT_RAW_KEY and hmac.compare_digest(
            token, _settings.SYSTEM_API_KEY,
        ):
            request.state.admin_principal = None  # ham anahtar / break-glass
            return None
    raise SystemAPIKeyError()


async def get_admin_access_payload(request: Request) -> dict:
    """Yalnız gerçek admin access JWT kabul eder (ham anahtar değil). logout/step-up için."""
    token = _extract_admin_token(request)
    if not token:
        raise SystemAPIKeyError()
    try:
        payload = admin_tokens.decode(token)
    except jwt.ExpiredSignatureError:
        raise TokenExpiredError()
    except jwt.PyJWTError:
        raise TokenInvalidError()
    if payload.get("type") != admin_tokens.TYPE_ACCESS:
        raise TokenInvalidError()
    if await admin_revocation.is_revoked(payload.get("jti")):
        raise TokenInvalidError()
    return payload


async def get_admin_principal(
    payload: dict = Depends(get_admin_access_payload),
) -> "Principal":
    return Principal(
        id=payload.get("sub", ""),
        role=payload.get("role", ""),
        email=payload.get("email"),
    )


def _client_ip(request: Request) -> str | None:
    """Denetim (audit) için GÜVENİLİR istemci IP'si (O3).

    nginx `X-Real-IP`'yi `$remote_addr` ile ezer → istemci sahteleyemez. `X-Forwarded-For`
    ise istemci tarafından öne değer eklenerek sahtelenebildiğinden audit bütünlüğü için
    KULLANILMAZ. nginx arkasında değilsek `request.client.host`'a düşülür.
    """
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()[:64] or None
    return request.client.host if request.client else None


def require_admin_permission(permission: str):  # noqa: ANN201 — FastAPI dependency factory
    """Belirli bir izni zorunlu kılan bağımlılık üretir (RBAC — C1 Aşama 3).

    - Kimlik: verify_system_api_key (admin JWT || ham anahtar).
    - Ham anahtar (break-glass) → rol yok → super_admin kabul edilir (tam yetki).
    - İzin step-up gerektiriyorsa (tablo yazma, tenant/admin yönetimi) ve kimlik gerçek
      bir admin ise, son N dakikada step-up yapılmış olmalı. Break-glass step-up'ı atlar.
    """

    async def _dep(
        request: Request,
        session: AsyncSession = Depends(get_db_session),
        _auth: object = Depends(verify_system_api_key),
    ) -> "Principal | None":
        principal: Principal | None = getattr(request.state, "admin_principal", None)
        role = principal.role if principal else admin_rbac.ROLE_SUPER_ADMIN

        if not admin_rbac.has_permission(role, permission):
            raise ForbiddenError("Bu işlem için yetkiniz yok.")

        if admin_rbac.requires_step_up(permission) and principal is not None:
            if not await admin_step_up.has_step_up(principal.id):
                raise ERPException(
                    status_code=403,
                    detail="Bu işlem için ek doğrulama (step-up) gerekli.",
                    error_code="STEP_UP_REQUIRED",
                )

        # Değişiklik yapan işlemler denetim izine yazılır (endpoint commit'iyle birlikte).
        # Kendi detaylı audit'ini yazan izinler (admin.manage) hariç.
        if admin_rbac.auto_audit(permission):
            params = dict(getattr(request, "path_params", {}) or {})
            await write_audit(
                session,
                action=f"admin.{permission}",
                actor=principal,
                actor_ip=_client_ip(request),
                target_type=params.get("table_key") and "table_row" or params.get("tenant_id") and "tenant" or None,
                target_id=params.get("row_id") or params.get("tenant_id") or params.get("integrator_id"),
                tenant_id=params.get("tenant_id"),
                detail={"method": request.method, "path": request.url.path, "params": params},
            )
        return principal

    return _dep
