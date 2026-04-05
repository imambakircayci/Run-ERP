import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class RegistrationCreate(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=255)
    contact_name: str = Field(..., min_length=2, max_length=255)
    contact_email: EmailStr
    contact_phone: str | None = Field(None, max_length=20)


class RegistrationStatusUpdate(BaseModel):
    status: Literal["approved", "rejected"]
    seat_limit: int | None = Field(None, ge=1, le=10000)
    admin_is_superuser: bool = True
    admin_permissions: list[str] = Field(default_factory=list)
    admin_notes: str | None = None


class RegistrationResponse(BaseModel):
    id: uuid.UUID
    company_name: str
    contact_name: str
    contact_email: str
    contact_phone: str | None
    status: str
    admin_notes: str | None
    tenant_id: uuid.UUID | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class RegistrationApprovalResponse(BaseModel):
    """Onay sonrası dönen zengin yanıt: başvuru + tenant + geçici şifre."""
    registration: RegistrationResponse
    tenant: "TenantInfo | None" = None
    generated_password: str | None = None


class TenantInfo(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    schema_name: str
    api_key: str
    seat_limit: int
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class RegistrationListItem(BaseModel):
    id: uuid.UUID
    company_name: str
    contact_name: str
    contact_email: str
    contact_phone: str | None
    status: str
    tenant_id: uuid.UUID | None = None
    created_at: datetime

    model_config = {"from_attributes": True}
