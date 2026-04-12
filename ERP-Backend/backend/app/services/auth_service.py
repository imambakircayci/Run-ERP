import uuid

import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import normalize_email
from app.core.exceptions import InvalidCredentialsError, TokenExpiredError, TokenInvalidError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.repositories.user_repository import UserRepository
from app.schemas.auth import TokenResponse
from app.services.tenant_license_service import TenantLicenseService


class AuthService:
    def __init__(self, session: AsyncSession, tenant_id: uuid.UUID, schema_name: str) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._schema_name = schema_name
        self._user_repo = UserRepository(session)

    @staticmethod
    def extract_tenant_id_from_refresh(refresh_token: str) -> str:
        """Refresh token'dan tenant_id bilgisini çıkarır."""
        try:
            data = decode_token(refresh_token)
        except jwt.ExpiredSignatureError:
            raise TokenExpiredError()
        except jwt.PyJWTError:
            raise TokenInvalidError()

        if data.get("type") != "refresh":
            raise TokenInvalidError()

        tenant_id = data.get("tenant_id")
        if not tenant_id:
            raise TokenInvalidError()
        return tenant_id

    @staticmethod
    def _assert_token_email_matches_user(token_email: str | None, user_email: str) -> None:
        if not token_email or normalize_email(token_email) != normalize_email(user_email):
            raise TokenInvalidError()

    async def login(self, email: str, password: str) -> TokenResponse:
        user = await self._user_repo.get_by_email(normalize_email(email))
        if not user or not verify_password(password, user.hashed_password):
            raise InvalidCredentialsError()

        if not user.is_active:
            raise InvalidCredentialsError()
        if not user.is_superuser and not user.is_primary_admin:
            if not await TenantLicenseService(self._session).has_active_company_license(
                self._tenant_id,
            ):
                raise InvalidCredentialsError()

        payload = {
            "sub": str(user.id),
            "tenant_id": str(self._tenant_id),
            "email": user.email,
        }

        return TokenResponse(
            access_token=create_access_token(payload),
            refresh_token=create_refresh_token(payload),
            must_change_password=user.must_change_password,
            email_verified=user.email_verified,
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
        self._assert_token_email_matches_user(data.get("email"), user.email)
        if not user.is_superuser and not user.is_primary_admin:
            if not await TenantLicenseService(self._session).has_active_company_license(
                self._tenant_id,
            ):
                raise InvalidCredentialsError()

        payload = {
            "sub": str(user.id),
            "tenant_id": data["tenant_id"],
            "email": user.email,
        }

        return TokenResponse(
            access_token=create_access_token(payload),
            refresh_token=create_refresh_token(payload),
            must_change_password=user.must_change_password,
            email_verified=user.email_verified,
        )
