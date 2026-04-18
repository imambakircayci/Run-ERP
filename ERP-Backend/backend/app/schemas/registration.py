import uuid
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.security import validate_password_strength


class SignupRequest(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=255)
    contact_name: str = Field(..., min_length=2, max_length=255)
    contact_email: EmailStr
    contact_phone: str | None = Field(None, max_length=20)
    password: str = Field(..., min_length=8, max_length=128, description="İlk yönetici hesabı şifresi")

    @field_validator("password")
    @classmethod
    def _password_policy(cls, v: str) -> str:
        if not validate_password_strength(v):
            raise ValueError(
                "Şifre en az bir küçük harf, bir büyük harf, bir rakam ve bir özel karakter içermelidir "
                "(8–128 karakter).",
            )
        return v


class SignupTenantInfo(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    schema_name: str
    api_key: str
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SignupResponse(BaseModel):
    tenant: SignupTenantInfo
