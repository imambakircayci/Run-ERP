"""Malzeme ana verisi — tenant şemasında (MARA + basit MARC/MBEW alanları, v1)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class MaterialMaster(TenantBase):
    __tablename__ = "material_master"
    __table_args__ = (UniqueConstraint("material_number", name="uq_material_master_number"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    material_number: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    short_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    material_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    material_group_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_groups.id", ondelete="SET NULL"),
        nullable=True,
    )
    procurement_type: Mapped[str] = mapped_column(String(40), nullable=False)

    base_unit_of_measure_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=False,
    )
    purchase_unit_of_measure_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=True,
    )
    sales_unit_of_measure_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=True,
    )
    stock_unit_of_measure_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("units_of_measure.id"),
        nullable=True,
    )

    purchase_price: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    sales_price: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    # Mal kabul (GR) sonrası hesaplanan özetler — karttan manuel girilmez
    last_purchase_unit_price: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    last_purchase_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    average_purchase_unit_price: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY")
    brand: Mapped[str | None] = mapped_column(String(120), nullable=True)
    vat_rate: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False, default=20)
    purchase_vat_rate: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    sales_vat_rate: Mapped[float | None] = mapped_column(Numeric(5, 2), nullable=True)
    special_consumption_tax_rate: Mapped[float] = mapped_column(
        Numeric(5, 2), nullable=False, default=0,
    )
    withholding_tax_code: Mapped[str | None] = mapped_column(String(10), nullable=True)

    stock_management_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    batch_tracking_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    serial_tracking_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    allow_negative_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    min_stock_level: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    max_stock_level: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    critical_stock_level: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False, default=0)
    reorder_quantity: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    lead_time_days: Mapped[int | None] = mapped_column(Integer, nullable=True)

    gtin: Mapped[str | None] = mapped_column(String(14), nullable=True)
    gl_account_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")

    all_branches: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
    )

    default_warehouse_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("warehouses.id", ondelete="SET NULL"),
        nullable=True,
    )

    bundle_type: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)

    legacy_material_number: Mapped[str | None] = mapped_column(String(50), nullable=True)
    source_system: Mapped[str | None] = mapped_column(String(50), nullable=True)
    migration_notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)