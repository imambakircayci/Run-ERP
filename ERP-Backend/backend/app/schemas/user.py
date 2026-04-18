import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator

from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH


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
    def strip_permissions_response(cls, value: list[str] | None) -> list[str]:
        del value
        return []
