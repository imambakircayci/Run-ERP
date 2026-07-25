"""Süper admin panelinde admin yönetimi uçları (C1 — admin.manage + admin.view).

Listeleme salt-okunur (PERM_ADMIN_VIEW). Değişiklik uçları PERM_ADMIN_MANAGE + step-up.
Break-glass (ham anahtar) principal=None gelir; super_admin sayılır.
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin_permission
from app.core.auth import rbac
from app.core.auth.principal import Principal
from app.db.session import get_db_session
from app.schemas.admin_auth import (
    AdminActiveUpdateRequest,
    AdminInviteRequest,
    AdminRoleUpdateRequest,
)
from app.schemas.common import APIResponse
from app.services.platform_admin_management_service import PlatformAdminManagementService

router = APIRouter()

# Break-glass (ham anahtar) için sentinel actor — gerçek admin id'lerine denk gelmez.
_BREAK_GLASS = Principal(
    id="00000000-0000-0000-0000-000000000000",
    role=rbac.ROLE_SUPER_ADMIN,
    email="break-glass",
)


def _actor(principal: Principal | None) -> Principal:
    return principal or _BREAK_GLASS


def _client_ip(request: Request) -> str | None:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()[:64] or None
    return request.client.host if request.client else None


@router.get("/admins", response_model=APIResponse)
async def list_admins(
    _p: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_VIEW)),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    data = await PlatformAdminManagementService(session).list_admins()
    return APIResponse(data=data)


@router.post("/admins", response_model=APIResponse)
async def invite_admin(
    body: AdminInviteRequest,
    request: Request,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    data = await PlatformAdminManagementService(session).invite(
        email=str(body.email), full_name=body.full_name, role=body.role,
        actor=_actor(principal), ip=_client_ip(request),
    )
    msg = "Admin davet edildi; geçici parola e-posta ile gönderildi." if data.get("email_sent") \
        else "Admin oluşturuldu ancak e-posta gönderilemedi; geçici parolayı elle iletin."
    return APIResponse(message=msg, data=data)


@router.patch("/admins/{admin_id}/role", response_model=APIResponse)
async def update_admin_role(
    admin_id: str,
    body: AdminRoleUpdateRequest,
    request: Request,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    data = await PlatformAdminManagementService(session).update_role(
        admin_id, body.role, _actor(principal), _client_ip(request),
    )
    return APIResponse(message="Rol güncellendi.", data=data)


@router.patch("/admins/{admin_id}/active", response_model=APIResponse)
async def update_admin_active(
    admin_id: str,
    body: AdminActiveUpdateRequest,
    request: Request,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    data = await PlatformAdminManagementService(session).set_active(
        admin_id, body.is_active, _actor(principal), _client_ip(request),
    )
    return APIResponse(message="Durum güncellendi.", data=data)


@router.post("/admins/{admin_id}/reset-mfa", response_model=APIResponse)
async def reset_admin_mfa(
    admin_id: str,
    request: Request,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    data = await PlatformAdminManagementService(session).reset_mfa(
        admin_id, _actor(principal), _client_ip(request),
    )
    return APIResponse(message="MFA sıfırlandı; kullanıcı sonraki girişte yeniden kuracak.", data=data)


@router.post("/admins/{admin_id}/resend-invite", response_model=APIResponse)
async def resend_admin_invite(
    admin_id: str,
    request: Request,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    data = await PlatformAdminManagementService(session).resend_invite(
        admin_id, _actor(principal), _client_ip(request),
    )
    msg = "Yeni geçici parola e-posta ile gönderildi." if data.get("email_sent") \
        else "E-posta gönderilemedi; geçici parolayı elle iletin."
    return APIResponse(message=msg, data=data)


@router.delete("/admins/{admin_id}", response_model=APIResponse)
async def delete_admin(
    admin_id: str,
    request: Request,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    await PlatformAdminManagementService(session).delete(
        admin_id, _actor(principal), _client_ip(request),
    )
    return APIResponse(message="Admin silindi.")
