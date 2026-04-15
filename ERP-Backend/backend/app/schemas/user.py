import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH
from app.core.permissions import normalize_permissions


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(
        ..., min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH,
    )
    full_name: str = Field(..., min_length=2, max_length=255)
    is_superuser: bool = False
    permissions: list[str] = Field(default_factory=list)

    @field_validator("permissions", mode="before")
    @classmethod
    def validate_permissions(cls, value: list[str] | None) -> list[str]:
        return normalize_permissions(value)


class UserUpdate(BaseModel):
    email: EmailStr | None = None
    full_name: str | None = Field(None, min_length=2, max_length=255)
    is_active: bool | None = None
    is_superuser: bool | None = None
    permissions: list[str] | None = None
    new_password: str | None = Field(
        default=None,
        min_length=MIN_PASSWORD_LENGTH,
        max_length=MAX_PASSWORD_LENGTH,
        description="E-posta değişince zorunlu; aynı e-postada yönetici şifre sıfırlaması için.",
    )

    @field_validator("permissions", mode="before")
    @classmethod
    def validate_permissions(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return normalize_permissions(value)

    @field_validator("new_password", mode="before")
    @classmethod
    def empty_password_none(cls, value: str | None) -> str | None:
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        return value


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
    permissions: list[str] = Field(default_factory=list)
    must_change_password: bool = False
    email_verified: bool = False
    created_at: datetime
    ui_layout: dict[str, Any] | None = None

    model_config = {"from_attributes": True}

    @field_validator("permissions", mode="before")
    @classmethod
    def normalize_response_permissions(cls, value: list[str] | None) -> list[str]:
        return normalize_permissions(value)
