import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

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
    must_change_password: bool = False
    email_verified: bool = False
    created_at: datetime
    ui_layout: dict[str, Any] | None = None

    model_config = ConfigDict(from_attributes=True, extra="ignore")

