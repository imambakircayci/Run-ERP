import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class MaterialAlternativeCreate(BaseModel):
    alternative_material_id: uuid.UUID
    priority: int = Field(default=0, ge=0)
    substitution_mode: str = Field(default="EQUIVALENT", max_length=20)
    notes: str | None = None

    @field_validator("substitution_mode")
    @classmethod
    def validate_substitution_mode(cls, v: str) -> str:
        u = v.strip().upper()
        allowed = {"EQUIVALENT", "SUPERSEDED"}
        if u not in allowed:
            raise ValueError(f"substitution_mode şu değerlerden biri olmalı: {', '.join(sorted(allowed))}")
        return u


class MaterialAlternativeResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID
    alternative_material_id: uuid.UUID
    priority: int
    substitution_mode: str
    notes: str | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
