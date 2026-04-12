import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, Field, model_validator


class UnitOfMeasureConversionCreate(BaseModel):
    material_id: uuid.UUID | None = None
    from_unit_id: uuid.UUID
    to_unit_id: uuid.UUID
    numerator: Annotated[Decimal, Field(gt=0)]
    denominator: Annotated[Decimal, Field(gt=0)] = Decimal("1")
    is_active: bool = True

    @model_validator(mode="after")
    def check_distinct_units(self) -> "UnitOfMeasureConversionCreate":
        if self.from_unit_id == self.to_unit_id:
            raise ValueError("Kaynak ve hedef birim farklı olmalıdır.")
        return self


class UnitOfMeasureConversionPatch(BaseModel):
    numerator: Annotated[Decimal | None, Field(None, gt=0)] = None
    denominator: Annotated[Decimal | None, Field(None, gt=0)] = None
    is_active: bool | None = None


class UnitOfMeasureConversionResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID | None
    from_unit_id: uuid.UUID
    to_unit_id: uuid.UUID
    numerator: Decimal
    denominator: Decimal
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
