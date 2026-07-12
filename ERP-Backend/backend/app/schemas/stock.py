import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field


class StockBalanceResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID
    warehouse_id: uuid.UUID
    on_hand_quantity: Decimal
    reserved_quantity: Decimal
    available_quantity: Decimal
    unit_of_measure_id: uuid.UUID
    last_movement_at: datetime | None
    updated_at: datetime

    model_config = {"from_attributes": True}


class StockMovementCreate(BaseModel):
    movement_type: str = Field(..., min_length=3, max_length=3)
    material_id: uuid.UUID
    quantity: Decimal = Field(..., gt=0, le=Decimal("99999999999999.9999"))
    unit_of_measure_id: uuid.UUID
    warehouse_id: uuid.UUID | None = Field(
        None,
        description="Çoklu depo modunda hareket deposu; boşsa merkez depo.",
    )
    reference_type: str | None = Field(None, max_length=40)
    reference_id: uuid.UUID | None = None
    bom_header_id: uuid.UUID | None = None
    reversed_movement_id: uuid.UUID | None = Field(
        None,
        description="İptal hareketlerinde (102, 262, …) terslenecek orijinal hareket",
    )
    note: str | None = None


class StockResetRequest(BaseModel):
    material_id: uuid.UUID
    warehouse_id: uuid.UUID | None = Field(None, description="Boşsa merkez depo (tek depo modunda da merkez).")
    note: str | None = None


class StockTransferRequest(BaseModel):
    source_material_id: uuid.UUID
    target_material_id: uuid.UUID
    quantity: Decimal = Field(..., gt=0, le=Decimal("99999999999999.9999"))
    warehouse_id: uuid.UUID | None = Field(
        None,
        description="Her iki malzeme için aynı depo; boşsa merkez depo.",
    )
    note: str | None = None


class StockWarehouseTransferRequest(BaseModel):
    from_warehouse_id: uuid.UUID
    to_warehouse_id: uuid.UUID
    material_id: uuid.UUID
    quantity: Decimal = Field(..., gt=0, le=Decimal("99999999999999.9999"))
    note: str | None = None


class StockMovementBatchRequest(BaseModel):
    """Çok-satırlı manuel hareket: tüm satırlar TEK transaction'da basılır (all-or-nothing)."""
    items: list[StockMovementCreate] = Field(..., min_length=1, max_length=200)


class StockWarehouseTransferBatchRequest(BaseModel):
    """Çok-satırlı depolar arası transfer: tüm satırlar TEK transaction'da basılır (all-or-nothing)."""
    items: list[StockWarehouseTransferRequest] = Field(..., min_length=1, max_length=200)


class StockMovementResponse(BaseModel):
    id: uuid.UUID
    material_id: uuid.UUID
    warehouse_id: uuid.UUID
    movement_type: str
    movement_type_label_tr: str | None = None
    quantity: Decimal = Field(
        ...,
        description="Stok yönüne göre imzalı miktar: giriş/artış pozitif, çıkış/azalış negatif.",
    )
    unit_of_measure_id: uuid.UUID
    reference_type: str | None
    reference_id: uuid.UUID | None
    bom_header_id: uuid.UUID | None
    reversed_movement_id: uuid.UUID | None
    note: str | None
    movement_date: datetime
    created_at: datetime
    created_by: uuid.UUID | None
    created_by_display: str | None = None

    model_config = {"from_attributes": True}