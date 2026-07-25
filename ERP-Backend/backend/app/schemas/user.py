import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH
from app.core.security import validate_password_strength


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(
        ..., min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH,
    )


class UserResponse(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    is_active: bool
    is_superuser: bool
    is_primary_admin: bool = False
    must_change_password: bool = False
    email_verified: bool = False
    is_locked: bool = False
    locked_at: datetime | None = None
    lock_reason: str | None = None
    created_at: datetime
    ui_layout: dict[str, Any] | None = None

    model_config = ConfigDict(from_attributes=True, extra="ignore")


class TenantUserCreate(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    full_name: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., max_length=MAX_PASSWORD_LENGTH)
    is_active: bool = True

    @field_validator("email", "full_name")
    @classmethod
    def trim_text(cls, value: str) -> str:
        return value.strip()

    @field_validator("password")
    @classmethod
    def password_rules(cls, value: str) -> str:
        v = (value or "").strip()
        if len(v) < MIN_PASSWORD_LENGTH or len(v) > MAX_PASSWORD_LENGTH:
            raise ValueError(
                f"Şifre {MIN_PASSWORD_LENGTH}–{MAX_PASSWORD_LENGTH} karakter arasında olmalıdır.",
            )
        if not validate_password_strength(v):
            raise ValueError(
                "Şifre en az bir küçük harf, bir büyük harf, bir rakam ve bir özel karakter içermelidir.",
            )
        return v


class TenantUserCreateResponse(BaseModel):
    user: UserResponse

