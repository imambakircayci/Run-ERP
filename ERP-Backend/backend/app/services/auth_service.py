import uuid

import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from datetime import datetime, timezone

from app.core.constants import normalize_email
from app.core.exceptions import AccountLockedError, InvalidCredentialsError, TokenExpiredError, TokenInvalidError
from app.services.login_rate_limiter import (
    LockoutAction,
    record_failed_attempt,
    record_successful_login,
    get_remaining_lockout_seconds,
)
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.repositories.user_repository import UserRepository
from app.schemas.auth import TokenResponse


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
        normalized = normalize_email(email)
        user = await self._user_repo.get_by_email(normalized)

        # Hesap kalıcı bloke kontrolü
        if user and user.is_locked:
            raise AccountLockedError()

        if not user or not verify_password(password, user.hashed_password):
            # Kullanıcı varsa başarısız denemeyi kaydet
            if user:
                action = await record_failed_attempt(normalized, self._schema_name)
                if action == LockoutAction.PERMANENT_LOCK:
                    await self._user_repo.update(user, {
                        "is_locked": True,
                        "locked_at": datetime.now(timezone.utc),
                        "lock_reason": "Çok fazla başarısız giriş denemesi.",
                        "must_change_password": True,
                    })
                    raise AccountLockedError()
                if action == LockoutAction.TEMP_LOCK_1M:
                    remaining = await get_remaining_lockout_seconds(normalized, self._schema_name)
                    raise AccountLockedError(
                        detail=f"Çok fazla başarısız deneme. {remaining or 60} saniye sonra tekrar deneyin.",
                        retry_after=remaining or 60,
                    )
                if action == LockoutAction.TEMP_LOCK_5M:
                    remaining = await get_remaining_lockout_seconds(normalized, self._schema_name)
                    raise AccountLockedError(
                        detail=f"Çok fazla başarısız deneme. {remaining or 300} saniye sonra tekrar deneyin.",
                        retry_after=remaining or 300,
                    )
            raise InvalidCredentialsError()

        if not user.is_active:
            raise InvalidCredentialsError()

        # Başarılı giriş — sayacı sıfırla
        await record_successful_login(normalized, self._schema_name)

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
