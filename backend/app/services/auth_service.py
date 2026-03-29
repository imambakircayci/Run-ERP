import uuid

import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import InvalidCredentialsError, TokenExpiredError, TokenInvalidError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.repositories.user_repository import UserRepository
from app.schemas.auth import TokenResponse


class AuthService:
    def __init__(self, session: AsyncSession, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._user_repo = UserRepository(session)

    async def login(self, email: str, password: str) -> TokenResponse:
        user = await self._user_repo.get_by_email(email)
        if not user or not verify_password(password, user.hashed_password):
            raise InvalidCredentialsError()

        if not user.is_active:
            raise InvalidCredentialsError()

        payload = {
            "sub": str(user.id),
            "tenant_id": str(self._tenant_id),
            "email": user.email,
        }

        return TokenResponse(
            access_token=create_access_token(payload),
            refresh_token=create_refresh_token(payload),
        )

    async def refresh(self, refresh_token: str) -> TokenResponse:
        try:
            data = decode_token(refresh_token)
        except jwt.ExpiredSignatureError:
            raise TokenExpiredError()
        except jwt.PyJWTError:
            raise TokenInvalidError()

        if data.get("type") != "refresh":
            raise TokenInvalidError()

        user = await self._user_repo.get_by_id(uuid.UUID(data["sub"]))
        if not user or not user.is_active:
            raise InvalidCredentialsError()

        payload = {
            "sub": str(user.id),
            "tenant_id": data["tenant_id"],
            "email": user.email,
        }

        return TokenResponse(
            access_token=create_access_token(payload),
            refresh_token=create_refresh_token(payload),
        )
