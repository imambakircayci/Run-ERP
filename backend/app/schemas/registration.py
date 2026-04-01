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
    admin_notes: str | None = None


class RegistrationResponse(BaseModel):
    id: uuid.UUID
    company_name: str
    contact_name: str
    contact_email: str
    contact_phone: str | None
    status: str
    admin_notes: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


class RegistrationListItem(BaseModel):
    id: uuid.UUID
    company_name: str
    contact_name: str
    contact_email: str
    contact_phone: str | None
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}
