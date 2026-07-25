import secrets
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import normalize_email
from app.core.exceptions import ERPException, ForbiddenError
from app.core.security import hash_password, validate_password_strength
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.services.email_service import EmailService
from app.services.otp_rate_limiter import clear_otp_attempts, record_failed_otp_attempt


class SecurityService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._user_repo = UserRepository(session)
        self._settings = get_settings()
        self._email_service = EmailService()

    @staticmethod
    def _generate_token() -> str:
        return f"{secrets.randbelow(900000) + 100000}"

    @staticmethod
    def _now() -> datetime:
        return datetime.now(timezone.utc)

    def _is_expired(self, sent_at: datetime | None, expires_in_minutes: int) -> bool:
        if sent_at is None:
            return True
        return sent_at + timedelta(minutes=expires_in_minutes) < self._now()

    async def _get_user_or_raise(self, user_id: uuid.UUID) -> User:
        user = await self._user_repo.get_by_id(user_id)
        if not user:
            raise ForbiddenError("Kullanıcı bulunamadı.")
        return user

    async def send_email_verification(self, user: User) -> None:
        if user.email_verified:
            raise ERPException(status_code=400, detail="Bu e-posta adresi zaten doğrulandı.")

        token = self._generate_token()
        await self._user_repo.update(
            user,
            {
                "email_verification_token": token,
                "email_verification_sent_at": self._now(),
            },
        )
        await self._email_service.send_email_verification_mail(
            to_email=user.email,
            full_name=user.full_name,
            token=token,
            expires_in_minutes=self._settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES,
        )

    async def verify_email(self, *, user_id: uuid.UUID, token: str) -> None:
        user = await self._get_user_or_raise(user_id)
        if user.email_verified:
            return
        if user.email_verification_token != token:
            is_locked = await record_failed_otp_attempt(user.email, "email_verify")
            if is_locked:
                await self._user_repo.update(
                    user,
                    {
                        "email_verification_token": None,
                        "email_verification_sent_at": None,
                    }
                )
                raise ForbiddenError("Çok fazla başarısız deneme yaptınız. Kodunuz iptal edildi, lütfen yeniden kod talep edin.")
            raise ForbiddenError("Doğrulama kodu geçersiz.")
        if self._is_expired(
            user.email_verification_sent_at,
            self._settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES,
        ):
            raise ForbiddenError("Doğrulama kodunun süresi doldu.")

        await clear_otp_attempts(user.email, "email_verify")

        await self._user_repo.update(
            user,
            {
                "email_verified": True,
                "email_verification_token": None,
                "email_verification_sent_at": None,
            },
        )

    async def send_email_change_verification(self, user: User, new_email: str) -> None:
        normalized_email = normalize_email(new_email)
        if normalized_email == normalize_email(user.email):
            raise ERPException(status_code=400, detail="Yeni e-posta adresi mevcut adresiniz ile aynı olamaz.")

        existing_user = await self._user_repo.get_by_email(normalized_email)
        if existing_user and existing_user.id != user.id:
            raise ERPException(status_code=400, detail="Bu e-posta adresi başka bir kullanıcı tarafından kullanılıyor.")

        token = self._generate_token()
        await self._user_repo.update(
            user,
            {
                "email_change_new_email": normalized_email,
                "email_change_new_token": token,
                "email_change_new_sent_at": self._now(),
            },
        )
        await self._email_service.send_email_change_verification_mail(
            to_email=normalized_email,
            full_name=user.full_name,
            token=token,
            expires_in_minutes=self._settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES,
        )

    async def confirm_email_change(self, *, user_id: uuid.UUID, new_email: str, token: str) -> None:
        user = await self._get_user_or_raise(user_id)
        normalized_email = normalize_email(new_email)

        if user.email_change_new_email != normalized_email:
            raise ForbiddenError("Doğrulama bekleyen e-posta adresi ile girdiğiniz adres eşleşmiyor.")
        if user.email_change_new_token != token:
            is_locked = await record_failed_otp_attempt(user.email, "email_change_confirm")
            if is_locked:
                await self._user_repo.update(
                    user,
                    {
                        "email_change_new_email": None,
                        "email_change_new_token": None,
                        "email_change_new_sent_at": None,
                    }
                )
                raise ForbiddenError("Çok fazla başarısız deneme yaptınız. Kodunuz iptal edildi, lütfen yeniden e-posta değiştirme talebi oluşturun.")
            raise ForbiddenError("Doğrulama kodu geçersiz.")
        if self._is_expired(
            user.email_change_new_sent_at,
            self._settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_MINUTES,
        ):
            raise ForbiddenError("Doğrulama kodunun süresi doldu.")

        existing_user = await self._user_repo.get_by_email(normalized_email)
        if existing_user and existing_user.id != user.id:
            raise ERPException(status_code=400, detail="Bu e-posta adresi başka bir kullanıcı tarafından kullanılıyor.")

        await clear_otp_attempts(user.email, "email_change_confirm")

        await self._user_repo.update(
            user,
            {
                "email": normalized_email,
                "email_verified": True,
                "email_verification_token": None,
                "email_verification_sent_at": None,
                "email_change_new_email": None,
                "email_change_new_token": None,
                "email_change_new_sent_at": None,
            },
        )

    async def send_password_reset(self, email: str) -> None:
        user = await self._user_repo.get_by_email(normalize_email(email))
        if not user or not user.is_active:
            return

        token = self._generate_token()
        await self._user_repo.update(
            user,
            {
                "password_reset_token": token,
                "password_reset_sent_at": self._now(),
            },
        )
        await self._email_service.send_password_reset_mail(
            to_email=user.email,
            full_name=user.full_name,
            token=token,
            expires_in_minutes=self._settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES,
        )

    async def validate_password_reset_token(self, *, email: str, token: str) -> None:
        user = await self._user_repo.get_by_email(normalize_email(email))
        if not user or not user.is_active:
            raise ForbiddenError("Kod geçersiz.")
        if user.password_reset_token != token:
            is_locked = await record_failed_otp_attempt(user.email, "pwd_reset")
            if is_locked:
                await self._user_repo.update(
                    user,
                    {
                        "password_reset_token": None,
                        "password_reset_sent_at": None,
                    }
                )
                raise ForbiddenError("Çok fazla başarısız deneme yaptınız. Kodunuz iptal edildi, lütfen yeniden şifre sıfırlama talebi oluşturun.")
            raise ForbiddenError("Kod geçersiz.")
        if self._is_expired(
            user.password_reset_sent_at,
            self._settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES,
        ):
            raise ForbiddenError("Kodun süresi doldu.")

    async def reset_password(self, *, email: str, token: str, new_password: str) -> None:
        if not validate_password_strength(new_password):
            raise ForbiddenError(
                "Yeni şifre en az 8 karakter olmalı; küçük harf, büyük harf, rakam ve özel karakter içermelidir.",
            )

        user = await self._user_repo.get_by_email(normalize_email(email))
        if not user or not user.is_active:
            raise ForbiddenError("Şifre yenileme işlemi tamamlanamadı.")

        await self.validate_password_reset_token(email=email, token=token)
        await clear_otp_attempts(user.email, "pwd_reset")

        update_fields: dict = {
            "hashed_password": hash_password(new_password),
            "password_reset_token": None,
            "password_reset_sent_at": None,
            "must_change_password": False,
            "token_version": (user.token_version or 0) + 1,
        }

        # Brute-force sonucu bloke edilmişse şifre sıfırlama ile kilidi kaldır
        if user.is_locked:
            update_fields.update({
                "is_locked": False,
                "locked_at": None,
                "lock_reason": None,
            })
            # Redis sayacını da temizle
            try:
                from app.services.login_rate_limiter import record_successful_login
                await record_successful_login(normalize_email(email), "")
            except Exception:
                pass  # Redis bağlantı hatası şifre sıfırlamayı engellemesin

        await self._user_repo.update(user, update_fields)
