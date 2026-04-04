import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class TenantCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    admin_email: str = Field(..., description="İlk yönetici kullanıcının e-postası")
    admin_password: str = Field(
        ..., min_length=8, max_length=128,
        description="İlk yönetici kullanıcının şifresi",
    )
    admin_full_name: str = Field(
        ..., min_length=2, max_length=255,
        description="İlk yönetici kullanıcının adı soyadı",
    )


class TenantResponse(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    schema_name: str
    api_key: str
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class TenantAdminListItem(TenantResponse):
    """Admin şirket listesi: başvuru üzerinden oluşan kayıtlar için iletişim bilgisi."""

    registration_contact_email: str | None = None
    registration_contact_name: str | None = None
