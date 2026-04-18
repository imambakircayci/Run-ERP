import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.security import (
    ConfirmEmailChangeRequest,
    SendEmailChangeVerificationRequest,
    VerifyEmailRequest,
)
from app.schemas.ui_layout import UiLayoutPatchRequest
from app.schemas.user import PasswordChange, UserResponse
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


@router.post("/me/change-password", response_model=APIResponse)
async def change_password(
    body: PasswordChange,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_tenant_session),
) -> APIResponse:
    service = UserService(session)
    await service.change_password(current_user.id, body)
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
