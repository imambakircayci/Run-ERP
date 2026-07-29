import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth_cookies import finalize_token_response
from app.api.deps import get_current_user, get_tenant_session, require_tenant_user_manager
from app.core.constants import normalize_email
from app.core.exceptions import DuplicateRecordError, ERPException, ForbiddenError
from app.core.security import hash_password
from app.models.tenant import Tenant
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.schemas.common import APIResponse
from app.schemas.favorites import FavoritesResponse, FavoritesUpdateRequest
from app.schemas.security import (
    ConfirmEmailChangeRequest,
    SendEmailChangeVerificationRequest,
    VerifyEmailRequest,
)
from app.schemas.ui_layout import UiLayoutPatchRequest
from app.schemas.user import PasswordChange, TenantUserCreate, TenantUserCreateResponse, UserResponse
from app.schemas.user_notes import (
    NotesResponse,
    NotesUpdateRequest,
    TasksResponse,
    TasksUpdateRequest,
)
from app.services.auth_service import AuthService
from app.services.global_user_email_service import GlobalUserEmailService
from app.services.security_service import SecurityService
from app.services.user_service import UserService

router = APIRouter()


@router.get("/me", response_model=APIResponse)
async def get_me(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    data = UserResponse.model_validate(current_user).model_dump(mode="json")

    # Destek oturumu şeffaflığı: arayüz bu bilgiyle "destek ekibi bağlı" bandını gösterir.
    # Oturum yoksa alan None kalır (mevcut istemciler etkilenmez).
    support_session = getattr(request.state, "support_session", None)
    data["support_session"] = (
        {
            "id": str(support_session.id),
            "admin_email": support_session.admin_email,
            "reason": support_session.reason,
            "started_at": support_session.started_at.isoformat(),
            "expires_at": support_session.expires_at.isoformat(),
        }
        if support_session is not None
        else None
    )
    return APIResponse(data=data)


@router.get("", response_model=APIResponse)
async def list_tenant_users(
    _: User = Depends(require_tenant_user_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    stmt = select(User).order_by(User.is_primary_admin.desc(), User.created_at.asc())
    rows = list((await session.execute(stmt)).scalars().all())
    return APIResponse(
        data=[UserResponse.model_validate(row).model_dump(mode="json") for row in rows],
    )


@router.post("", response_model=APIResponse)
async def create_tenant_user(
    request: Request,
    body: TenantUserCreate,
    _: User = Depends(require_tenant_user_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    tenant_id = uuid.UUID(request.state.tenant_id)
    schema_name = request.state.schema_name
    email = normalize_email(body.email)
    if "@" not in email:
        raise ERPException(status_code=400, detail="Geçerli bir e-posta adresi girin.")

    await GlobalUserEmailService(session).assert_email_unique_globally(
        email,
        allow_tenant_id=tenant_id,
        allow_user_id=None,
    )
    await session.execute(text(f'SET search_path TO "{schema_name}", public'))

    active_count = (
        await session.execute(select(func.count()).select_from(User).where(User.is_active.is_(True)))
    ).scalar_one()
    tenant = await session.get(Tenant, tenant_id)
    seat_limit = int(getattr(tenant, "seat_limit", 999) or 999)
    if body.is_active and int(active_count) >= seat_limit:
        raise ERPException(
            status_code=409,
            detail=f"Aktif kullanıcı limiti dolu ({seat_limit}). Yeni kullanıcı açmadan önce lisans limitini artırın veya bir kullanıcıyı pasifleştirin.",
        )

    if await UserRepository(session).get_by_email(email):
        raise DuplicateRecordError("Bu e-posta adresi bu şirkette zaten kayıtlı.")

    user = User(
        email=email,
        full_name=body.full_name,
        hashed_password=hash_password(body.password),
        is_active=body.is_active,
        is_superuser=False,
        is_primary_admin=False,
        row_acl=[],
        must_change_password=False,
        email_verified=True,
    )
    created = await UserRepository(session).create(user)
    await session.commit()
    return APIResponse(
        message="Alt kullanıcı oluşturuldu.",
        data=TenantUserCreateResponse(
            user=UserResponse.model_validate(created),
        ).model_dump(mode="json"),
    )


@router.patch("/me/ui-layout", response_model=APIResponse)
async def patch_my_ui_layout(
    request: Request,
    body: UiLayoutPatchRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    service = UserService(session)
    user = await service.update_my_ui_layout(
        current_user,
        body,
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
    )
    await session.commit()
    return APIResponse(
        message="Arayüz düzeni güncellendi.",
        data=UserResponse.model_validate(user).model_dump(mode="json"),
    )


# ── Favori uygulamalar ─────────────────────────────────────────────

@router.get("/me/favorites", response_model=APIResponse)
async def get_my_favorites(
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    raw = current_user.ui_layout if isinstance(current_user.ui_layout, dict) else {}
    ids = raw.get("favorite_route_ids") or []
    return APIResponse(data=FavoritesResponse(favorite_route_ids=ids).model_dump())


@router.put("/me/favorites", response_model=APIResponse)
async def update_my_favorites(
    body: FavoritesUpdateRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    service = UserService(session)
    user = await service.update_favorites(current_user, body.favorite_route_ids)
    await session.commit()
    return APIResponse(
        message="Favori uygulamalar güncellendi.",
        data=UserResponse.model_validate(user).model_dump(mode="json"),
    )


@router.post("/me/change-password", response_model=APIResponse)
async def change_password(
    body: PasswordChange,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    """Şifreyi değiştirir; token_version++ ile DİĞER oturumları düşürür.

    Mevcut istemcinin çıkmaması için taze token'lar döndürülür (web'de refresh cookie'ye
    yazılır — Aşama 3/4).
    """
    service = UserService(session)
    user = await service.change_password(current_user.id, body)
    auth = AuthService(
        session, uuid.UUID(request.state.tenant_id), request.state.schema_name,
    )
    tokens = auth.issue_tokens_for(user)
    await session.commit()
    return APIResponse(
        message="Şifre başarıyla değiştirildi.",
        data=finalize_token_response(request, response, tokens),
    )


@router.post("/me/logout-all-sessions", response_model=APIResponse)
async def logout_all_sessions(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    """Kullanıcının diğer tüm cihaz/oturumlarını kapatır (token_version++).

    Mevcut istemci ayakta kalsın diye taze token'lar döndürülür (web'de refresh cookie'ye — Aşama 3/4).
    """
    auth = AuthService(
        session, uuid.UUID(request.state.tenant_id), request.state.schema_name,
    )
    await auth.bump_token_version_for(current_user)
    tokens = auth.issue_tokens_for(current_user)
    await session.commit()
    return APIResponse(
        message="Diğer tüm oturumlar kapatıldı.",
        data=finalize_token_response(request, response, tokens),
    )


@router.post("/me/send-email-verification", response_model=APIResponse)
async def send_email_verification(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    await SecurityService(session).send_email_verification(current_user)
    return APIResponse(message="Doğrulama kodu e-posta adresinize gönderildi.")


@router.post("/me/verify-email", response_model=APIResponse)
async def verify_email(
    body: VerifyEmailRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    await SecurityService(session).verify_email(
        user_id=current_user.id,
        token=body.token.strip(),
    )
    return APIResponse(message="E-posta adresiniz doğrulandı.")


@router.post("/me/email-change/send-verification", response_model=APIResponse)
async def send_email_change_verification(
    body: SendEmailChangeVerificationRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    await SecurityService(session).send_email_change_verification(
        current_user,
        body.new_email,
    )
    return APIResponse(message="Doğrulama kodu yeni e-posta adresinize gönderildi.")


@router.post("/me/email-change/confirm", response_model=APIResponse)
async def confirm_email_change(
    body: ConfirmEmailChangeRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    await SecurityService(session).confirm_email_change(
        user_id=current_user.id,
        new_email=body.new_email,
        token=body.token.strip(),
    )
    return APIResponse(message="E-posta adresiniz güncellendi.")


# ── Notes ──────────────────────────────────────────────────────────

@router.get("/me/notes", response_model=APIResponse)
async def get_my_notes(
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    raw = current_user.notes or {}
    payload = NotesResponse(pages=raw.get("pages", []))
    return APIResponse(data=payload.model_dump())


@router.put("/me/notes", response_model=APIResponse)
async def update_my_notes(
    body: NotesUpdateRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    service = UserService(session)
    user = await service.update_notes(current_user, body)
    await session.commit()
    raw = user.notes or {}
    payload = NotesResponse(pages=raw.get("pages", []))
    return APIResponse(message="Notlar kaydedildi.", data=payload.model_dump())


# ── Tasks ──────────────────────────────────────────────────────────

@router.get("/me/tasks", response_model=APIResponse)
async def get_my_tasks(
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    raw = current_user.tasks or {}
    payload = TasksResponse(tasks=raw.get("tasks", []))
    return APIResponse(data=payload.model_dump())


@router.put("/me/tasks", response_model=APIResponse)
async def update_my_tasks(
    body: TasksUpdateRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    service = UserService(session)
    user = await service.update_tasks(current_user, body)
    await session.commit()
    raw = user.tasks or {}
    payload = TasksResponse(tasks=raw.get("tasks", []))
    return APIResponse(message="Görevler kaydedildi.", data=payload.model_dump())


@router.patch("/{user_id}/lock", response_model=APIResponse)
async def lock_user(
    user_id: uuid.UUID,
    _: User = Depends(require_tenant_user_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    """Kullanıcıyı bloke eder (admin işlemi)."""
    repo = UserRepository(session)
    user = await repo.get_by_id(user_id)
    if not user:
        raise ForbiddenError("Kullanıcı bulunamadı.")
    if user.is_primary_admin:
        raise ForbiddenError("Ana yönetici hesabı bloke edilemez.")
    if user.is_locked:
        return APIResponse(message="Kullanıcı zaten bloke durumunda.")

    await repo.update(user, {
        "is_locked": True,
        "locked_at": datetime.now(timezone.utc),
        "lock_reason": "Admin tarafından bloke edildi.",
    })
    return APIResponse(
        message="Kullanıcı bloke edildi.",
        data=UserResponse.model_validate(user).model_dump(mode="json"),
    )


@router.patch("/{user_id}/unlock", response_model=APIResponse)
async def unlock_user(
    user_id: uuid.UUID,
    _: User = Depends(require_tenant_user_manager),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    """Kullanıcının blokesini kaldırır ve şifre değişikliğini zorunlu kılar."""
    repo = UserRepository(session)
    user = await repo.get_by_id(user_id)
    if not user:
        raise ForbiddenError("Kullanıcı bulunamadı.")
    if not user.is_locked:
        return APIResponse(message="Kullanıcı zaten bloke değil.")

    await repo.update(user, {
        "is_locked": False,
        "locked_at": None,
        "lock_reason": None,
        "must_change_password": True,
    })
    return APIResponse(
        message="Kullanıcı blokesi kaldırıldı. Kullanıcı bir sonraki girişte şifresini değiştirmek zorundadır.",
        data=UserResponse.model_validate(user).model_dump(mode="json"),
    )

