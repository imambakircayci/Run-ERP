"""Kasa defteri — kasa uyarlaması ve hesap planı ile GL hesabına bağlanır."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class CashJournal(TenantBase):
    """Benzersizlik: şirket kodu + kasa numarası + para birimi (senkronizasyonda indeks)."""

    __tablename__ = "cash_journals"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    branch_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("branches.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    company_code: Mapped[str] = mapped_column(String(4), nullable=False)
    journal_number: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    currency_code: Mapped[str] = mapped_column(String(3), nullable=False, server_default="TRY")
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    gl_account_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("gl_accounts.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
