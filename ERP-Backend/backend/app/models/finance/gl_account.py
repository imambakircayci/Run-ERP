"""Genel hesap planı (GL) — tenant master."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class GlAccount(TenantBase):
    __tablename__ = "gl_accounts"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(512), nullable=False)
    account_type: Mapped[str] = mapped_column(String(32), nullable=False)
    account_class: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    normal_balance: Mapped[str] = mapped_column(String(1), nullable=False)

    is_reconciliation: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
    )
    reconciliation_kind: Mapped[str | None] = mapped_column(String(20), nullable=True)

    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("gl_accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    is_postable: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true",
    )
    currency_restriction: Mapped[str | None] = mapped_column(String(3), nullable=True)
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
