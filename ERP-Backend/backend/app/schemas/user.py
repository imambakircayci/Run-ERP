import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field

from app.core.constants import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(
        ..., min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH,
    )
    full_name: str = Field(..., min_length=2, max_length=255)
    is_superuser: bool = False


class UserUpdate(BaseModel):
    email: EmailStr | None = None
    full_name: str | None = Field(None, min_length=2, max_length=255)
    is_active: bool | None = None
    is_superuser: bool | None = None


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
    must_change_password: bool = False
    created_at: datetime

    model_config = {"from_attributes": True}
