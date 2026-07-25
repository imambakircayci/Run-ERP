"""Admin auth (C1) istek/yanıt şemaları."""

from pydantic import BaseModel, EmailStr, Field

from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH


class AdminLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=MAX_PASSWORD_LENGTH)


class AdminMfaRequest(BaseModel):
    challenge_token: str
    code: str = Field(..., min_length=4, max_length=20)


class AdminEnrollStartRequest(BaseModel):
    challenge_token: str


class AdminEnrollConfirmRequest(BaseModel):
    challenge_token: str
    code: str = Field(..., min_length=6, max_length=8)
    new_password: str = Field(
        ..., min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH,
    )


class AdminRefreshRequest(BaseModel):
    refresh_token: str


class AdminLogoutRequest(BaseModel):
    refresh_token: str | None = None


class AdminStepUpRequest(BaseModel):
    code: str = Field(..., min_length=4, max_length=20)


# ── Admin yönetimi (super_admin) ────────────────────────────────────────────
class AdminInviteRequest(BaseModel):
    email: EmailStr
    full_name: str | None = Field(default=None, max_length=255)
    role: str = Field(..., max_length=20)


class AdminRoleUpdateRequest(BaseModel):
    role: str = Field(..., max_length=20)


class AdminActiveUpdateRequest(BaseModel):
    is_active: bool
