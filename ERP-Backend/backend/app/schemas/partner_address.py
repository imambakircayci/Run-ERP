"""Partner adres CRUD şemaları."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class PartnerAddressCreate(BaseModel):
    address_type: str = Field(..., max_length=20)
    label: str = Field(..., min_length=1, max_length=128)
    address_line1: str = Field(..., min_length=1, max_length=512)
    address_line2: str | None = Field(default=None, max_length=512)
    district: str = Field(..., min_length=1, max_length=128)
    city: str = Field(..., min_length=1, max_length=128)
    postal_code: str | None = Field(default=None, max_length=32)
    country: str = Field(..., min_length=2, max_length=2)
    phone: str | None = Field(default=None, max_length=64)
    contact_name: str | None = Field(default=None, max_length=255)
    is_default_delivery: bool = False
    is_active: bool = True


class PartnerAddressPatch(BaseModel):
    address_type: str | None = Field(default=None, max_length=20)
    label: str | None = Field(default=None, max_length=128)
    address_line1: str | None = Field(default=None, max_length=512)
    address_line2: str | None = None
    district: str | None = None
    city: str | None = None
    postal_code: str | None = None
    country: str | None = Field(default=None, max_length=2)
    phone: str | None = None
    contact_name: str | None = None
    is_default_delivery: bool | None = None
    is_active: bool | None = None


class PartnerAddressResponse(BaseModel):
    id: uuid.UUID
    partner_id: uuid.UUID
    address_type: str
    label: str
    address_line1: str
    address_line2: str | None
    district: str
    city: str
    postal_code: str | None
    country: str
    phone: str | None
    contact_name: str | None
    is_default_delivery: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    def to_snapshot(self) -> str:
        parts = [
            self.label,
            self.address_line1,
            self.address_line2 or "",
            f"{self.district} / {self.city}",
            self.postal_code or "",
            self.country,
            self.phone or "",
            self.contact_name or "",
        ]
        return "\n".join(p for p in parts if p and p.strip())
