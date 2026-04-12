"""Kasa — para birimi satırları (uyarlama); kasa + para birimi başına GL hesabı."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class CashJournalCurrencyLine(TenantBase):
    __tablename__ = "cash_journal_currency_lines"
    __table_args__ = (
        UniqueConstraint(
            "cash_journal_id",
            "currency_code",
            name="uq_cash_journal_currency",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    cash_journal_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("cash_journals.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    company_code: Mapped[str] = mapped_column(String(4), nullable=False, default="1000")
    currency_code: Mapped[str] = mapped_column(String(3), nullable=False)
    para_sira: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    gl_account_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("gl_accounts.id", ondelete="RESTRICT"),
        nullable=False,
    )
    journal_text: Mapped[str | None] = mapped_column(String(30), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
