import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import revocation as user_revocation
from app.core.config import get_settings
from app.core.constants import normalize_email
from app.core.exceptions import (
    AccountLockedError,
    ForbiddenError,
    InvalidCredentialsError,
    TokenExpiredError,
    TokenInvalidError,
)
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
    user_access_ttl_seconds,
    user_refresh_ttl_seconds,
    verify_password,
)
from app.repositories.user_repository import UserRepository
from app.schemas.auth import TokenResponse

_settings = get_settings()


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

        payload = self._token_payload(user, self._tenant_id)
        return TokenResponse(
            access_token=create_access_token(payload),
            refresh_token=create_refresh_token(payload),
            must_change_password=user.must_change_password,
            email_verified=user.email_verified,
        )
        
    @staticmethod
    def _token_payload(user: Any, tenant_id: object) -> dict[str, Any]:
        """Access/refresh ortak gövdesi. `tv` = kullanıcının oturum çağı (token_version)."""
        return {
            "sub": str(user.id),
            "tenant_id": str(tenant_id),
            "email": user.email,
            "tv": user.token_version,
        }

    async def _bump_token_version(self, sub: str | None) -> None:
        """Kullanıcının token_version'ını artırır → tüm eski token'ları geçersiz kılar.

        Reuse detection'da çağrılır; çağıran hemen ardından TokenInvalidError fırlatır.
        `get_db_session` hata durumunda rollback yaptığından bump'ı BURADA commit'liyoruz.
        """
        if not sub:
            return
        try:
            user_id = uuid.UUID(str(sub))
        except (ValueError, TypeError):
            return
        user = await self._user_repo.get_by_id(user_id)
        if user is None:
            return
        user.token_version = (user.token_version or 0) + 1
        await self._session.commit()

    async def bump_token_version_for(self, user: Any) -> int:
        """Verilen kullanıcının oturum çağını artırır (şifre değişimi / logout-all). Yeni değeri döner."""
        user.token_version = (user.token_version or 0) + 1
        await self._session.flush()
        return user.token_version

    def issue_tokens_for(self, user: Any) -> TokenResponse:
        """Mevcut kullanıcı için taze access+refresh üretir (token_version bump sonrası kullanılır)."""
        payload = self._token_payload(user, self._tenant_id)
        return TokenResponse(
            access_token=create_access_token(payload),
            refresh_token=create_refresh_token(payload),
            must_change_password=user.must_change_password,
            email_verified=user.email_verified,
        )

    async def login(self, email: str, password: str) -> TokenResponse:
        user = await self._user_repo.get_by_email(normalize_email(email))
        if not user or not user.is_active:
            raise InvalidCredentialsError()

        now = datetime.now(timezone.utc)
        # Brute-force: hesap geçici kilitliyse şifreyi kontrol etmeden reddet.
        if user.locked_until and user.locked_until > now:
            raise ForbiddenError(
                "Hesap çok sayıda hatalı giriş nedeniyle geçici olarak kilitlendi. "
                "Lütfen bir süre sonra tekrar deneyin.",
            )

        if not verify_password(password, user.hashed_password):
            # Hatalı giriş sayacını artır; eşiği aşınca geçici kilit uygula.
            # get_db_session hata durumunda rollback yapacağından bump'ı BURADA commit'liyoruz.
            user.failed_attempts = (user.failed_attempts or 0) + 1
            if user.failed_attempts >= _settings.LOGIN_MAX_FAILED_ATTEMPTS:
                user.locked_until = now + timedelta(minutes=_settings.LOGIN_LOCKOUT_MINUTES)
            await self._session.commit()
            raise InvalidCredentialsError()

        # Başarı → sayaç/kilidi sıfırla (varsa).
        if user.failed_attempts or user.locked_until:
            user.failed_attempts = 0
            user.locked_until = None

        return self.issue_tokens_for(user)

    @staticmethod
    async def logout(access_payload: dict[str, Any], refresh_token: str | None) -> None:
        """Access ve (verildiyse) refresh token'ın jti'sini denylist'e yazar.

        Redis erişimi olmayan ortamlarda (test vb.) sessizce geçilir — logout
        istemci tarafında zaten oturumu kapatır.
        """
        access_jti = access_payload.get("jti")
        try:
            if access_jti:
                await user_revocation.revoke_user_jti(access_jti, user_access_ttl_seconds())
            if refresh_token:
                try:
                    rp = decode_token(refresh_token)
                except jwt.PyJWTError:
                    rp = {}
                if rp.get("type") == "refresh" and rp.get("jti"):
                    await user_revocation.revoke_user_jti(
                        rp["jti"], user_refresh_ttl_seconds(),
                    )
        except Exception:  # noqa: BLE001 — Redis yoksa logout istemci tarafında yeter
            pass

    async def refresh(self, refresh_token: str) -> TokenResponse:
        try:
            data = decode_token(refresh_token)
        except jwt.ExpiredSignatureError:
            raise TokenExpiredError()
        except jwt.PyJWTError:
            raise TokenInvalidError()

        if data.get("type") != "refresh":
            raise TokenInvalidError()

        jti = data.get("jti")
        # Reuse detection: iptal edilmiş (logout ya da zaten rotate edilmiş) refresh tekrar geldi.
        # Kısa "grace" penceresindeyse eşzamanlı yenileme kabul edilir; değilse hırsızlık sayılır →
        # kullanıcının TÜM oturumları düşürülür (token_version++). Bkz. Aşama 2.
        if await user_revocation.is_user_revoked(jti):
            if not await user_revocation.in_rotation_grace(jti):
                await self._bump_token_version(data.get("sub"))
            raise TokenInvalidError()

        user = await self._user_repo.get_by_id(uuid.UUID(data["sub"]))
        if not user or not user.is_active:
            raise InvalidCredentialsError()
        self._assert_token_email_matches_user(data.get("email"), user.email)

        # Oturum çağı (token_version) uyuşmuyorsa oturum toplu iptal edilmiştir (Aşama 3).
        token_tv = data.get("tv")
        if token_tv is not None and token_tv != user.token_version:
            raise TokenInvalidError()

        # Rotation: eski refresh'i iptal et + kısa grace işareti. Redis yoksa atla (fail-open).
        if jti:
            try:
                await user_revocation.revoke_user_jti(jti, user_refresh_ttl_seconds())
                await user_revocation.mark_rotation_grace(
                    jti, _settings.REFRESH_REUSE_GRACE_SECONDS,
                )
            except Exception:  # noqa: BLE001 — Redis yoksa rotation atla, token yine de yenilensin
                pass

        return self.issue_tokens_for(user)
