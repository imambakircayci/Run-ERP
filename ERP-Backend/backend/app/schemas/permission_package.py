import uuid
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.permissions import ALL_PERMISSION_KEYS, get_permission_definition


class PermissionPackageItemPayload(BaseModel):
    permission_key: str
    unit_price: float = Field(..., ge=0)
    is_default_selected: bool = False

    @field_validator("permission_key", mode="before")
    @classmethod
    def validate_permission_key(cls, value: Any) -> str:
        key = str(value or "").strip()
        if key not in ALL_PERMISSION_KEYS:
            raise ValueError("Geçersiz izin anahtarı.")
        return key


class PermissionPackageCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=200)
    description: str | None = None
    currency: str = Field(default="TRY", min_length=3, max_length=3)
    duration_months: int = Field(default=12, ge=1, le=60)
    base_price: float = Field(default=0, ge=0)
    is_active: bool = True
    items: list[PermissionPackageItemPayload] = Field(default_factory=list)

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: Any) -> str:
        name = str(value or "").strip()
        if len(name) < 2:
            raise ValueError("Paket adı zorunludur.")
        return name

    @field_validator("currency", mode="before")
    @classmethod
    def normalize_currency(cls, value: Any) -> str:
        return str(value or "TRY").strip().upper() or "TRY"

    @model_validator(mode="after")
    def validate_duplicates(self) -> "PermissionPackageCreate":
        keys = [item.permission_key for item in self.items]
        if len(set(keys)) != len(keys):
            raise ValueError("Aynı izin anahtarı pakette birden fazla kez kullanılamaz.")
        return self


class PermissionPackageUpdate(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=200)
    description: str | None = None
    currency: str | None = Field(None, min_length=3, max_length=3)
    duration_months: int | None = Field(None, ge=1, le=60)
    base_price: float | None = Field(None, ge=0)
    is_active: bool | None = None
    items: list[PermissionPackageItemPayload] | None = None

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, value: Any) -> str | None:
        if value is None:
            return None
        name = str(value).strip()
        if len(name) < 2:
            raise ValueError("Paket adı zorunludur.")
        return name

    @field_validator("currency", mode="before")
    @classmethod
    def normalize_currency(cls, value: Any) -> str | None:
        if value is None:
            return None
        return str(value).strip().upper() or None


class PermissionPackageItemResponse(BaseModel):
    id: uuid.UUID
    permission_key: str
    label: str
    group: str
    kind: str
    unit_price: float
    is_default_selected: bool


class PermissionPackageResponse(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    currency: str
    duration_months: int
    base_price: float
    is_active: bool
    items: list[PermissionPackageItemResponse] = Field(default_factory=list)
    created_at: str
    updated_at: str


class PackageBundleSelectionInput(BaseModel):
    package_id: uuid.UUID
    selected_groups: list[str] = Field(default_factory=list)


class PackageQuoteRequest(BaseModel):
    selections: list[PackageBundleSelectionInput] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_selections(self) -> "PackageQuoteRequest":
        package_ids = [str(item.package_id) for item in self.selections]
        if len(set(package_ids)) != len(package_ids):
            raise ValueError("Aynı paket birden fazla kez seçilemez.")
        seen_groups: set[str] = set()
        for selection in self.selections:
            for raw_group in selection.selected_groups:
                group = raw_group.strip()
                if not group:
                    continue
                normalized_group = group.casefold()
                if normalized_group in seen_groups:
                    raise ValueError("Aynı modül farklı paketlerde birden fazla kez seçilemez.")
                seen_groups.add(normalized_group)
        return self


class PackageQuotePackageResponse(BaseModel):
    package_id: uuid.UUID
    package_name: str
    duration_months: int
    base_price: float
    selected_groups: list[str] = Field(default_factory=list)


class PackageQuoteLineResponse(BaseModel):
    item_id: uuid.UUID
    package_id: uuid.UUID
    package_name: str
    permission_key: str
    label: str
    group: str
    kind: str
    unit_price: float
    is_default_selected: bool
    line_total: float


class PackageQuoteResponse(BaseModel):
    currency: str
    duration_months: int
    subtotal_amount: float
    total_amount: float
    selected_packages: list[PackageQuotePackageResponse] = Field(default_factory=list)
    selected_items: list[PackageQuoteLineResponse] = Field(default_factory=list)


def label_for_permission(permission_key: str) -> tuple[str, str, str]:
    item = get_permission_definition(permission_key)
    if not item:
        return permission_key, "Diğer", "action"
    return item.label, item.group, item.kind
