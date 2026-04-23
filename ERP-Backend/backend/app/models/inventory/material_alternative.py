"""Malzeme alternatifleri — aynı işlev için yerine kullanılabilir malzemeler."""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class MaterialAlternative(TenantBase):
    __tablename__ = "material_alternatives"
    __table_args__ = (
        UniqueConstraint("material_id", "alternative_material_id", name="uq_material_alternative_pair"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    alternative_material_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("material_master.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    substitution_mode: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="EQUIVALENT",
        server_default=text("'EQUIVALENT'"),
        comment="EQUIVALENT | SUPERSEDED",
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
