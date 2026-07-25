"""Malzeme eşleştirme log tablosu (tenant).

Tedarikçi malzeme kodu/adı ↔ ERP malzeme kodu/adı eşleşmesini kalıcı kaydeder.
Sonraki eşleştirmelerde otomatik öneri yapılır.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class MaterialMappingLog(TenantBase):
    __tablename__ = "material_mapping_log"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    supplier_material_code: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    supplier_material_name: Mapped[str | None] = mapped_column(String(500), nullable=True, index=True)
    our_material_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)
    our_material_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    our_material_name: Mapped[str | None] = mapped_column(String(500), nullable=True)
    partner_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)
    partner_name: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
