"""Tenant başına e-Belge seri sayaçları (prefix+yıl → son numara).

Sıralı belge numarası tahsisi için. Tahsis SELECT ... FOR UPDATE ile atomiktir;
NES gönderimi başarısız olursa transaction rollback edilir ve numara serbest kalır
(boşluk oluşmaz).
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class EBelgeSerialCounter(TenantBase):
    __tablename__ = "ebelge_serial_counters"
    __table_args__ = (UniqueConstraint("prefix", "year", name="uq_ebelge_serial_prefix_year"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    prefix: Mapped[str] = mapped_column(String(3), nullable=False)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    last_number: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
