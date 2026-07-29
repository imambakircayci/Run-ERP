from fastapi import HTTPException, status


class ERPException(HTTPException):
    """Tüm proje hatalarının atasıdır."""

    def __init__(
        self,
        status_code: int,
        detail: str,
        error_code: str | None = None,
    ) -> None:
        super().__init__(status_code=status_code, detail=detail)
        self.error_code = error_code


class TenantNotFoundError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant bulunamadı.",
            error_code="TENANT_NOT_FOUND",
        )


class TenantHeaderMissingError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="X-Tenant-ID header zorunludur.",
            error_code="TENANT_HEADER_MISSING",
        )


class TenantAccessDeniedError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu tenant'a erişim yetkiniz yok.",
            error_code="TENANT_ACCESS_DENIED",
        )


class PasswordTooLongError(ERPException):
    """bcrypt 72 BAYTtan uzun parolayı hash'leyemez (Türkçe harfler 2 bayt tutar)."""

    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Parola çok uzun. Türkçe karakterler iki katı yer kapladığından "
                "parolanızı kısaltın (en fazla 72 bayt)."
            ),
            error_code="PASSWORD_TOO_LONG",
        )


class InvalidCredentialsError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Geçersiz kimlik bilgileri.",
            error_code="INVALID_CREDENTIALS",
        )


class AmbiguousEmailTenantError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Bu e-posta birden fazla şirket hesabı ile ilişkili. "
                "Lütfen yöneticinizle iletişime geçin."
            ),
            error_code="AMBIGUOUS_EMAIL_TENANT",
        )


class TokenExpiredError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token süresi dolmuş.",
            error_code="TOKEN_EXPIRED",
        )


class TokenInvalidError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Geçersiz token.",
            error_code="TOKEN_INVALID",
        )


class DuplicateRecordError(ERPException):
    def __init__(self, detail: str = "Bu kayıt zaten mevcut.") -> None:
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            detail=detail,
            error_code="DUPLICATE_RECORD",
        )


class ForbiddenError(ERPException):
    def __init__(self, detail: str = "Bu işlem için yetkiniz yok.") -> None:
        super().__init__(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail,
            error_code="FORBIDDEN",
        )


class SystemAPIKeyError(ERPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Geçersiz veya eksik System API Key.",
            error_code="INVALID_SYSTEM_KEY",
        )


class AccountLockedError(ERPException):
    """Hesap brute-force veya admin tarafından bloke edildiğinde."""
    def __init__(
        self,
        detail: str = "Hesabınız bloke edildi. Şifrenizi sıfırlayın veya yöneticinizle iletişime geçin.",
        retry_after: int | None = None,
    ) -> None:
        super().__init__(
            status_code=423,
            detail=detail,
            error_code="ACCOUNT_LOCKED",
        )
        self.retry_after = retry_after


class RateLimitExceededError(ERPException):
    """IP veya email bazlı rate limit aşıldığında."""
    def __init__(self, retry_after: int = 60) -> None:
        super().__init__(
            status_code=429,
            detail=f"Çok fazla istek. Lütfen {retry_after} saniye sonra tekrar deneyin.",
            error_code="RATE_LIMIT_EXCEEDED",
        )
        self.retry_after = retry_after

