from pydantic import BaseModel, EmailStr, Field

from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(
        ..., min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH,
    )


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    must_change_password: bool = False
    email_verified: bool = False


class RefreshTokenRequest(BaseModel):
    # Web istemcide refresh HttpOnly cookie'den okunur → gövdede gelmeyebilir (Aşama 4).
    refresh_token: str | None = None


class LogoutRequest(BaseModel):
    # Verilirse refresh token da iptal edilir (denylist). Opsiyonel — eski istemci uyumu.
    refresh_token: str | None = None
