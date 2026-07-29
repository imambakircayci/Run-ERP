"""Destek portalı okuma uçları — `/api/v1/admin/support/*` ve `/api/v1/admin/audit`.

Hepsi salt-okunur ve `audit.view` izni ister (super_admin + support_admin; read_only
rolünde bu izin YOKTUR). Salt-okuma izinleri denetim izine yazılmaz — aksi halde her
liste görüntülemesi audit tablosunu şişirirdi (bkz. rbac.READ_PERMISSIONS).

Destek oturumu açma (impersonation) bu dosyada değil: Aşama 4.

Bkz. docs/destek-portali/gelistirme-plani.md — Aşama 3.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin_permission
from app.core.auth import rbac
from app.core.auth.principal import Principal
from app.db.session import get_db_session
from app.schemas.common import APIResponse
from app.services.support_service import DEFAULT_PER_PAGE, MAX_PER_PAGE, SupportService
from app.services.support_session_service import MIN_REASON_LENGTH, SupportSessionService

router = APIRouter()

_AuditView = Depends(require_admin_permission(rbac.PERM_AUDIT_VIEW))
_Impersonate = Depends(require_admin_permission(rbac.PERM_SUPPORT_IMPERSONATE))

# Break-glass (ham anahtar) ile gelen çağrıda principal None olur. Denetim izi
# "kim bağlandı" sorusunu cevaplayamayacağı için destek oturumu AÇILMASINA izin verilmez.
# Sonlandırma bunun dışındadır (bkz. end_support_session): erişimi kesme yolu her zaman açık.
_BREAK_GLASS_REJECTED = (
    "Destek oturumu ham sistem anahtarıyla açılamaz; adınıza tanımlı admin hesabıyla "
    "giriş yapın."
)

#: Ham anahtarla yapılan sonlandırma için denetim aktörü (admin_management.py ile aynı desen).
_BREAK_GLASS_ACTOR = Principal(
    id="00000000-0000-0000-0000-000000000000",
    role=rbac.ROLE_SUPER_ADMIN,
    email="break-glass",
)


def _service(session: AsyncSession) -> SupportService:
    return SupportService(session)


def _client_ip(request: Request) -> str | None:
    """Denetim için güvenilir IP — nginx X-Real-IP'yi ezer (bkz. güvenlik bulgusu O3)."""
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()[:64] or None
    return request.client.host if request.client else None


def _require_named_admin(principal: Principal | None) -> Principal:
    from app.core.exceptions import ERPException

    if principal is None:
        raise ERPException(status_code=403, detail=_BREAK_GLASS_REJECTED)
    return principal


class SupportSessionStartRequest(BaseModel):
    tenant_id: str
    target_user_id: str
    #: ZORUNLU — denetim izinde ve tenant'a gösterilen şeffaflık kaydında yer alır.
    reason: str = Field(min_length=MIN_REASON_LENGTH, max_length=1000)


@router.get("/support/tenants", response_model=APIResponse)
async def list_support_tenants(
    window_hours: int = Query(24, ge=1, le=720),
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Şirket listesi + son N saatteki aktivite/hata sayaçları."""
    return APIResponse(data=await _service(session).list_tenants(window_hours=window_hours))


@router.get("/support/tenants/{tenant_id}/users", response_model=APIResponse)
async def list_support_tenant_users(
    tenant_id: str,
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    return APIResponse(data=await _service(session).list_tenant_users(tenant_id))


@router.get("/support/activity", response_model=APIResponse)
async def list_support_activity(
    tenant_id: str | None = None,
    user_id: str | None = None,
    request_id: str | None = None,
    support_session_id: str | None = None,
    only_failed: bool = False,
    method: str | None = None,
    search: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: int = Query(1, ge=1),
    per_page: int = Query(DEFAULT_PER_PAGE, ge=1, le=MAX_PER_PAGE),
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    return APIResponse(
        data=await _service(session).list_activity(
            tenant_id=tenant_id,
            user_id=user_id,
            request_id=request_id,
            support_session_id=support_session_id,
            only_failed=only_failed,
            method=method,
            search=search,
            date_from=date_from,
            date_to=date_to,
            page=page,
            per_page=per_page,
        ),
    )


@router.get("/support/activity/{activity_id}", response_model=APIResponse)
async def get_support_activity(
    activity_id: int,
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    return APIResponse(data=await _service(session).get_activity(activity_id))


@router.get("/support/errors", response_model=APIResponse)
async def list_support_errors(
    tenant_id: str | None = None,
    user_id: str | None = None,
    request_id: str | None = None,
    fingerprint: str | None = None,
    source: str | None = None,
    search: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: int = Query(1, ge=1),
    per_page: int = Query(DEFAULT_PER_PAGE, ge=1, le=MAX_PER_PAGE),
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    return APIResponse(
        data=await _service(session).list_errors(
            tenant_id=tenant_id,
            user_id=user_id,
            request_id=request_id,
            fingerprint=fingerprint,
            source=source,
            search=search,
            date_from=date_from,
            date_to=date_to,
            page=page,
            per_page=per_page,
        ),
    )


@router.get("/support/error-groups", response_model=APIResponse)
async def list_support_error_groups(
    tenant_id: str | None = None,
    window_hours: int = Query(168, ge=1, le=8760),
    limit: int = Query(50, ge=1, le=MAX_PER_PAGE),
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Parmak izine göre gruplanmış hatalar — "aynı hata kaç kez, en son ne zaman"."""
    return APIResponse(
        data=await _service(session).list_error_groups(
            tenant_id=tenant_id, window_hours=window_hours, limit=limit,
        ),
    )


@router.get("/support/errors/{error_id}", response_model=APIResponse)
async def get_support_error(
    error_id: int,
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Hata detayı: stack trace, maskeli istek gövdesi ve aynı istekteki aktivite."""
    return APIResponse(data=await _service(session).get_error(error_id))


@router.get("/support/timeline", response_model=APIResponse)
async def get_support_timeline(
    tenant_id: str | None = None,
    user_id: str | None = None,
    request_id: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    limit: int = Query(100, ge=1, le=MAX_PER_PAGE),
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Aktivite + hata kayıtlarının birleşik zaman çizelgesi."""
    return APIResponse(
        data=await _service(session).timeline(
            tenant_id=tenant_id,
            user_id=user_id,
            request_id=request_id,
            date_from=date_from,
            date_to=date_to,
            limit=limit,
        ),
    )


# ── Destek oturumu (impersonation) ───────────────────────────────────────────
@router.post("/support/sessions", response_model=APIResponse)
async def start_support_session(
    body: SupportSessionStartRequest,
    request: Request,
    principal: Principal | None = _Impersonate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Tenant kullanıcısı adına destek oturumu açar ve `support_access` token'ı döndürür.

    İzin `support.impersonate` **step-up** gerektirir (bkz. rbac.STEP_UP_PERMISSIONS):
    admin son N dakika içinde TOTP'sini yeniden doğrulamış olmalıdır.
    """
    data = await SupportSessionService(session).start(
        tenant_id=body.tenant_id,
        target_user_id=body.target_user_id,
        reason=body.reason,
        actor=_require_named_admin(principal),
        ip=_client_ip(request),
    )
    return APIResponse(message="Destek oturumu açıldı.", data=data)


@router.delete("/support/sessions/{session_id}", response_model=APIResponse)
async def end_support_session(
    session_id: str,
    request: Request,
    principal: Principal | None = _Impersonate,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Oturumu sonlandırır — erişim, token'ın süresi dolmadan anında kesilir.

    Oturum AÇMANIN aksine break-glass (ham anahtar) burada kabul edilir: acil bir
    durumda aktif bir destek erişimini kesecek yolun her koşulda açık kalması gerekir.
    Denetim kaydı aktörü "break-glass" olarak gösterir.
    """
    data = await SupportSessionService(session).end(
        session_id, actor=principal or _BREAK_GLASS_ACTOR, ip=_client_ip(request),
    )
    return APIResponse(message="Destek oturumu sonlandırıldı.", data=data)


@router.get("/support/sessions", response_model=APIResponse)
async def list_support_sessions(
    tenant_id: str | None = None,
    admin_id: str | None = None,
    active_only: bool = False,
    limit: int = Query(50, ge=1, le=MAX_PER_PAGE),
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    return APIResponse(
        data=await SupportSessionService(session).list_sessions(
            tenant_id=tenant_id, admin_id=admin_id, active_only=active_only, limit=limit,
        ),
    )


@router.get("/audit", response_model=APIResponse)
async def list_admin_audit(
    actor_id: str | None = None,
    tenant_id: str | None = None,
    action: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: int = Query(1, ge=1),
    per_page: int = Query(DEFAULT_PER_PAGE, ge=1, le=MAX_PER_PAGE),
    _p: Principal | None = _AuditView,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Admin denetim izi (`admin_audit_log`) — izin tanımlıydı ama okuma ucu yoktu."""
    return APIResponse(
        data=await _service(session).list_admin_audit(
            actor_id=actor_id,
            tenant_id=tenant_id,
            action=action,
            date_from=date_from,
            date_to=date_to,
            page=page,
            per_page=per_page,
        ),
    )
