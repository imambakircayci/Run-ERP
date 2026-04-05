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
    seat_limit: int = Field(..., ge=1, le=10000, description="Aktif kullanıcı hakkı")


class TenantResponse(BaseModel):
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


class TenantUsageStats(BaseModel):
    total_user_count: int = 0
    active_user_count: int = 0
    passive_user_count: int = 0
    remaining_seats: int = 0


class TenantPrimaryUserSummary(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    is_active: bool
    is_superuser: bool
    permissions: list[str] = Field(default_factory=list)
    created_at: datetime


class TenantAdminListItem(TenantResponse):
    """Admin şirket listesi: başvuru üzerinden oluşan kayıtlar için iletişim bilgisi."""

    registration_contact_email: str | None = None
    registration_contact_name: str | None = None
    total_user_count: int = 0
    active_user_count: int = 0
    passive_user_count: int = 0
    remaining_seats: int = 0
    primary_user: TenantPrimaryUserSummary | None = None


class TenantCurrentSummary(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    seat_limit: int
    is_active: bool
    total_user_count: int = 0
    active_user_count: int = 0
    passive_user_count: int = 0
    remaining_seats: int = 0


class TenantStatusUpdate(BaseModel):
    is_active: bool | None = None
    seat_limit: int | None = Field(None, ge=1, le=10000)
    primary_user_is_superuser: bool | None = None
    primary_user_permissions: list[str] | None = None
