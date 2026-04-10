"""Evrensel muhasebe satırı (ACDOCA benzeri satır)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class FiUniversalJournalLine(TenantBase):
    __tablename__ = "fi_universal_journal_lines"
    __table_args__ = (
        UniqueConstraint("fi_document_id", "line_no", name="uq_fi_journal_doc_line_no"),
        CheckConstraint("dc_indicator IN ('B','A')", name="ck_fi_journal_dc"),
        CheckConstraint("amount_doc > 0", name="ck_fi_journal_amount_doc_pos"),
        CheckConstraint("amount_local > 0", name="ck_fi_journal_amount_local_pos"),
        CheckConstraint("fx_rate > 0", name="ck_fi_journal_fx_pos"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    fi_document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("fi_documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    line_no: Mapped[int] = mapped_column(Integer, nullable=False)
    branch_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("branches.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    gl_account_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("gl_accounts.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    gl_account_code: Mapped[str] = mapped_column(String(64), nullable=False)
    dc_indicator: Mapped[str] = mapped_column(String(1), nullable=False)

    amount_doc: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    document_currency_code: Mapped[str] = mapped_column(String(3), nullable=False)
    fx_rate: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False, server_default="1")
    amount_local: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    local_currency_code: Mapped[str] = mapped_column(String(3), nullable=False)

    line_text: Mapped[str] = mapped_column(String(1024), nullable=False)
    reference_no: Mapped[str | None] = mapped_column(String(128), nullable=True)
    posting_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)

    ledger: Mapped[str] = mapped_column(String(8), nullable=False, server_default="0L")

    partner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    partner_role: Mapped[str | None] = mapped_column(String(20), nullable=True)

    bank_account_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bank_accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    cash_journal_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("cash_journals.id", ondelete="SET NULL"),
        nullable=True,
    )

    cost_center_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    special_code_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)

    source_module: Mapped[str | None] = mapped_column(String(40), nullable=True)
    source_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    source_line_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)

    open_item_managed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
    )
    clearing_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    clearing_document_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    clearing_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    tax_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    tax_base_amount: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True)
    withholding_code: Mapped[str | None] = mapped_column(String(32), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)

    document: Mapped["FiDocument"] = relationship("FiDocument", back_populates="lines")
