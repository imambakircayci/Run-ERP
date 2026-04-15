import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, has_permission
from app.core.exceptions import ERPException, ForbiddenError
from app.core.permissions import (
    USERS_CREATE,
    USERS_DELETE,
    USERS_STATUS,
    USERS_UPDATE,
    USERS_VIEW,
)
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.security import (
    ConfirmEmailChangeRequest,
    SendEmailChangeVerificationRequest,
    VerifyEmailRequest,
)
from app.schemas.ui_layout import UiLayoutPatchRequest
from app.schemas.user import PasswordChange, UserCreate, UserResponse, UserUpdate
from app.services.security_service import SecurityService
from app.services.user_service import UserService

router = APIRouter()


@router.get("/me", response_model=APIResponse)
async def get_me(current_user: User = Depends(get_current_user)) -> APIResponse:
    return APIResponse(
        data=UserResponse.model_validate(current_user).model_dump(mode="json"),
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


@router.post("", response_model=APIResponse)
async def create_user(
    request: Request,
    body: UserCreate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    if not has_permission(current_user, USERS_CREATE):
        raise ForbiddenError("Kullanıcı oluşturma yetkiniz yok.")
    if body.permissions and not has_permission(current_user, USERS_UPDATE):
        raise ForbiddenError("Kullanıcı izinlerini düzenleme yetkiniz yok.")
    if body.is_superuser and not current_user.is_superuser:
        raise ForbiddenError("Yönetici kullanıcı oluşturma yetkiniz yok.")

    service = UserService(session)
    user = await service.create_user(
        body,
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
    )
    return APIResponse(
        message="Kullanıcı oluşturuldu.",
        data=UserResponse.model_validate(user).model_dump(mode="json"),
    )


@router.get("", response_model=APIResponse)
async def list_users(
    skip: int = 0,
    limit: int = 100,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    if not has_permission(current_user, USERS_VIEW):
        raise ForbiddenError("Kullanıcı listesini görüntüleme yetkiniz yok.")

    service = UserService(session)
    users = await service.list_users(skip=skip, limit=limit)
    return APIResponse(
        data=[UserResponse.model_validate(u).model_dump(mode="json") for u in users],
    )


@router.patch("/{user_id}", response_model=APIResponse)
async def update_user(
    request: Request,
    user_id: uuid.UUID,
    body: UserUpdate,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    if user_id == current_user.id:
        if body.is_active is False:
            raise ForbiddenError("Kendi hesabınızı pasife alamazsınız.")
        if body.is_superuser is False:
            raise ForbiddenError("Kendi yönetici yetkinizi kaldıramazsınız.")

    if body.is_active is not None and not has_permission(current_user, USERS_STATUS):
        raise ForbiddenError("Kullanıcı durumu değiştirme yetkiniz yok.")

    updates_identity = any(
        value is not None
        for value in (body.email, body.full_name, body.permissions, body.new_password)
    )
    if updates_identity and not has_permission(current_user, USERS_UPDATE):
        raise ForbiddenError("Kullanıcı düzenleme yetkiniz yok.")

    if body.is_superuser is not None and not current_user.is_superuser:
        raise ForbiddenError("Yönetici yetkisi verme yetkiniz yok.")

    if user_id == current_user.id and (
        body.email is not None or body.new_password is not None
    ):
        raise ForbiddenError(
            "Kendi e-posta veya şifrenizi bu uçtan değiştiremezsiniz; hesap / güvenlik ekranını kullanın.",
        )

    tenant_id = uuid.UUID(request.state.tenant_id)
    service = UserService(session)
    user = await service.update_user(
        user_id,
        body,
        tenant_id=tenant_id,
        schema_name=request.state.schema_name,
    )
    if not user:
        raise ERPException(status_code=404, detail="Kullanıcı bulunamadı.")
    return APIResponse(
        message="Kullanıcı güncellendi.",
        data=UserResponse.model_validate(user).model_dump(mode="json"),
    )


@router.post("/me/change-password", response_model=APIResponse)
async def change_password(
    body: PasswordChange,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    service = UserService(session)
    await service.change_password(current_user.id, body)
    # Yanıt dönmeden önce commit: istemci ardından getMe/catalog atınca eski must_change satırı görünmesin.
    await session.commit()
    return APIResponse(message="Şifre başarıyla değiştirildi.")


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


@router.delete("/{user_id}", response_model=APIResponse)
async def delete_user(
    user_id: uuid.UUID,
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    if not has_permission(current_user, USERS_DELETE):
        raise ForbiddenError("Kullanıcı silme yetkiniz yok.")
    if user_id == current_user.id:
        raise ForbiddenError("Kendi hesabınızı silemezsiniz.")
    service = UserService(session)
    deleted = await service.delete_user(user_id, schema_name=request.state.schema_name)
    if not deleted:
        raise ERPException(status_code=404, detail="Kullanıcı bulunamadı.")
    return APIResponse(message="Kullanıcı silindi.")
