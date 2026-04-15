import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

from app.schemas.permission_package import PackageQuoteRequest, PackageQuoteResponse


class RegistrationCreate(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=255)
    contact_name: str = Field(..., min_length=2, max_length=255)
    contact_email: EmailStr
    contact_phone: str | None = Field(None, max_length=20)
    requested_user_count: int = Field(..., ge=1, le=500)
    package_selection: PackageQuoteRequest


class RegistrationStatusUpdate(BaseModel):
    status: Literal["approved", "rejected"]
    admin_notes: str | None = None


class RegistrationResponse(BaseModel):
    id: uuid.UUID
    company_name: str
    contact_name: str
    contact_email: str
    contact_phone: str | None
    requested_user_count: int
    status: str
    admin_notes: str | None
    tenant_id: uuid.UUID | None = None
    selected_package_name: str | None = None
    package_selection: PackageQuoteResponse | None = None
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
    requested_user_count: int
    status: str
    tenant_id: uuid.UUID | None = None
    selected_package_name: str | None = None
    package_selection: PackageQuoteResponse | None = None
    created_at: datetime

    model_config = {"from_attributes": True}
