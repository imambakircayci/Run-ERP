import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.permission_package import (
    PackageQuoteLineResponse,
    PackageQuotePackageResponse,
    PackageQuoteRequest,
)

LicensePaymentMethod = Literal["card", "bank"]
class CompanyLicenseSummary(BaseModel):
    id: uuid.UUID
    currency: str
    payment_method: str | None = None
    seat_count: int
    used_seat_count: int = 0
    remaining_seat_count: int = 0
    starts_at: datetime
    ends_at: datetime
    subtotal_amount: float
    total_amount: float
    selected_packages: list[PackageQuotePackageResponse] = Field(default_factory=list)
    selected_items: list[PackageQuoteLineResponse] = Field(default_factory=list)


class LicenseCurrentStateResponse(BaseModel):
    company_license: CompanyLicenseSummary | None = None
    registration_quote: "RegistrationQuoteSummary | None" = None
    requested_user_count: int = 0
    used_seat_count: int = 0
    remaining_seat_count: int = 0
    estimated_total_amount: float = 0
    payment_requests: list["LicenseActivationRequestResponse"] = Field(default_factory=list)
    available_items: list[PackageQuoteLineResponse] = Field(default_factory=list)


class RegistrationQuoteSummary(BaseModel):
    currency: str
    duration_months: int
    subtotal_amount: float
    total_amount: float
    selected_packages: list[PackageQuotePackageResponse] = Field(default_factory=list)
    selected_items: list[PackageQuoteLineResponse] = Field(default_factory=list)


class LicenseRenewalMode:
    REGISTRATION_CATALOG = "registration_catalog"
    CURRENT_LICENSE = "current_license"
    # Mevcut dönemde yalnızca lisansta olmayan modüller; kalan süreye göre oransal ücret.
    ADDON_CATALOG = "addon_catalog"


class LicenseRenewalPreviewRequest(BaseModel):
    """Lisans uzatma — önizleme (güncel paket kataloğu veya mevcut lisans kalemleri)."""

    mode: str = Field(..., description="registration_catalog | current_license")
    seat_count: int = Field(..., ge=1, le=5000)
    selections: PackageQuoteRequest | None = None

    @model_validator(mode="after")
    def validate_mode(self) -> "LicenseRenewalPreviewRequest":
        if self.mode not in (
            LicenseRenewalMode.REGISTRATION_CATALOG,
            LicenseRenewalMode.CURRENT_LICENSE,
            LicenseRenewalMode.ADDON_CATALOG,
        ):
            raise ValueError("Geçersiz mod.")
        if self.mode in (LicenseRenewalMode.REGISTRATION_CATALOG, LicenseRenewalMode.ADDON_CATALOG) and not self.selections:
            raise ValueError("Paket seçimi için selections zorunludur.")
        return self


class LicenseRenewalPreviewResponse(BaseModel):
    currency: str
    per_seat_amount: float
    total_amount: float
    seat_count: int
    used_user_count: int
    extend_months: int = 12
    new_starts_at: datetime
    new_ends_at: datetime
    package_name_snapshot: str
    selected_packages: list[PackageQuotePackageResponse] = Field(default_factory=list)
    selected_items: list[PackageQuoteLineResponse] = Field(default_factory=list)
    remaining_period_ratio: float | None = Field(
        default=None,
        description="Mevcut dönemde kalan süre / tam dönem oranı (addon_catalog).",
    )


class LicenseRenewalStartRequest(BaseModel):
    mode: str
    seat_count: int = Field(..., ge=1, le=5000)
    selections: PackageQuoteRequest | None = None
    payment_method: LicensePaymentMethod

    @model_validator(mode="after")
    def validate_mode(self) -> "LicenseRenewalStartRequest":
        if self.mode not in (
            LicenseRenewalMode.REGISTRATION_CATALOG,
            LicenseRenewalMode.CURRENT_LICENSE,
            LicenseRenewalMode.ADDON_CATALOG,
        ):
            raise ValueError("Geçersiz mod.")
        if self.mode in (LicenseRenewalMode.REGISTRATION_CATALOG, LicenseRenewalMode.ADDON_CATALOG) and not self.selections:
            raise ValueError("Paket seçimi için selections zorunludur.")
        return self


class SeatChangePreviewRequest(BaseModel):
    target_seat_count: int = Field(..., ge=1, le=5000)


class SeatChangePreviewResponse(BaseModel):
    kind: Literal["increase", "decrease", "unchanged"]
    current_seat_count: int
    target_seat_count: int
    delta_seats: int
    used_user_count: int
    currency: str
    """Artışta kalan süreye göre hesaplanan ek ödeme; azalışta 0."""
    additional_amount: float = 0.0
    remaining_period_ratio: float = Field(
        ...,
        description="Lisans döneminde kalan süre oranı (0–1), mevcut sözleşme fiyatına göre oransal ücret için.",
    )


class SeatChangeStartRequest(BaseModel):
    target_seat_count: int = Field(..., ge=1, le=5000)
    payment_method: LicensePaymentMethod


class SeatChangeDecreaseRequest(BaseModel):
    target_seat_count: int = Field(..., ge=1, le=5000)


class LicenseActivationRequestCreate(BaseModel):
    payment_method: LicensePaymentMethod


class LicenseActivationRequestReview(BaseModel):
    status: Literal["approved", "rejected"]
    admin_notes: str | None = None


class LicenseActivationRequestResponse(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    tenant_name: str | None = None
    package_name: str
    status: str
    currency: str
    payment_method: str
    seat_count: int
    total_amount: float
    starts_at: datetime
    ends_at: datetime
    selected_items: list[PackageQuoteLineResponse] = Field(default_factory=list)
    selected_packages: list[PackageQuotePackageResponse] = Field(default_factory=list)
    admin_notes: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None
    is_renewal: bool = False
    renewal_quote_mode: str | None = Field(
        default=None,
        description="registration_catalog | current_license — yalnızca yenileme taleplerinde",
    )
    request_kind: str | None = Field(
        default=None,
        description="seat_change | renewal — ayrım için; boş eski kayıt veya lisans başlatma",
    )


class CompanyLicenseActivationGroup(BaseModel):
    tenant_id: uuid.UUID
    tenant_name: str | None = None
    requested_user_count: int = 0
    registration_total_amount: float = 0
    company_license_end_at: datetime | None = None
    company_license_start_at: datetime | None = None
    selected_packages: list[PackageQuotePackageResponse] = Field(default_factory=list)
    requests: list[LicenseActivationRequestResponse] = Field(default_factory=list)


LicenseCurrentStateResponse.model_rebuild()
