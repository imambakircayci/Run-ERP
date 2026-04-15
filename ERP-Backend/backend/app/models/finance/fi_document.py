"""Muhasebe belge başlığı (BKPF benzeri)."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class FiDocument(TenantBase):
    __tablename__ = "fi_documents"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    document_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    document_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    source_module: Mapped[str | None] = mapped_column(String(40), nullable=True)
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)

    branch_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("branches.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    posting_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    document_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    fiscal_year: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    posting_period: Mapped[int] = mapped_column(Integer, nullable=False)

    currency_code: Mapped[str] = mapped_column(String(3), nullable=False)
    local_currency_code: Mapped[str] = mapped_column(String(3), nullable=False, server_default="TRY")

    header_text: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    reference_no: Mapped[str | None] = mapped_column(String(128), nullable=True)

    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft", server_default="draft")

    reversal_of_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("fi_documents.id", ondelete="SET NULL"),
        nullable=True,
    )

    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    lines: Mapped[list["FiUniversalJournalLine"]] = relationship(
        "FiUniversalJournalLine",
        back_populates="document",
        cascade="all, delete-orphan",
    )
