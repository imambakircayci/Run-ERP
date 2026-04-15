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
    license_package_name: str | None = None
    license_start_at: datetime | None = None
    license_end_at: datetime | None = None
    is_active: bool
    screen_override_route_ids: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class TenantUsageStats(BaseModel):
    total_user_count: int = 0
    active_user_count: int = 0
    passive_user_count: int = 0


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
    registration_package_name: str | None = None
    requested_user_count: int = 0
    total_user_count: int = 0
    active_user_count: int = 0
    passive_user_count: int = 0
    primary_user: TenantPrimaryUserSummary | None = None


class TenantCurrentSummary(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    license_package_name: str | None = None
    license_start_at: datetime | None = None
    license_end_at: datetime | None = None
    is_active: bool
    total_user_count: int = 0
    active_user_count: int = 0
    passive_user_count: int = 0


class TenantScreenOverrideResponse(BaseModel):
    tenant_id: uuid.UUID
    screen_override_route_ids: list[str] = Field(default_factory=list)
    default_route_ids: list[str] = Field(default_factory=list)
    effective_route_ids: list[str] = Field(default_factory=list)
    uses_package_defaults: bool = True


class TenantScreenOverrideUpdate(BaseModel):
    screen_override_route_ids: list[str] = Field(default_factory=list)


class TenantStatusUpdate(BaseModel):
    is_active: bool | None = None
    primary_user_is_superuser: bool | None = None
    primary_user_permissions: list[str] | None = None


class TenantUserOverviewItem(BaseModel):
    """Admin şirket detayı: tenant kullanıcısı + lisans özeti."""

    user_id: uuid.UUID
    email: str
    full_name: str
    is_active: bool
    is_primary_admin: bool
    packages_text: str
    modules_text: str
    license_status_text: str


class TenantUsersOverviewResponse(BaseModel):
    total_users: int
    active_users: int
    passive_users: int
    users: list[TenantUserOverviewItem] = Field(default_factory=list)
