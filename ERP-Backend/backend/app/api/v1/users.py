import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, require_superuser
from app.core.exceptions import ERPException
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.user import PasswordChange, UserCreate, UserResponse, UserUpdate
from app.services.user_service import UserService

router = APIRouter()


@router.get("/me", response_model=APIResponse)
async def get_me(current_user: User = Depends(get_current_user)) -> APIResponse:
    return APIResponse(
        data=UserResponse.model_validate(current_user).model_dump(mode="json"),
    )


@router.post("", response_model=APIResponse)
async def create_user(
    request: Request,
    body: UserCreate,
    session: AsyncSession = Depends(get_tenant_session),
    _admin: User = Depends(require_superuser),
) -> APIResponse:
    service = UserService(session)
    user = await service.create_user(body, schema_name=request.state.schema_name)
    return APIResponse(
        message="Kullanıcı oluşturuldu.",
        data=UserResponse.model_validate(user).model_dump(mode="json"),
    )


@router.get("", response_model=APIResponse)
async def list_users(
    skip: int = 0,
    limit: int = 100,
    session: AsyncSession = Depends(get_tenant_session),
    _admin: User = Depends(require_superuser),
) -> APIResponse:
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
    _admin: User = Depends(require_superuser),
) -> APIResponse:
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
    return APIResponse(message="Şifre başarıyla değiştirildi.")


@router.delete("/{user_id}", response_model=APIResponse)
async def delete_user(
    user_id: uuid.UUID,
    session: AsyncSession = Depends(get_tenant_session),
    _admin: User = Depends(require_superuser),
) -> APIResponse:
    service = UserService(session)
    deleted = await service.delete_user(user_id)
    if not deleted:
        raise ERPException(status_code=404, detail="Kullanıcı bulunamadı.")
    return APIResponse(message="Kullanıcı silindi.")
