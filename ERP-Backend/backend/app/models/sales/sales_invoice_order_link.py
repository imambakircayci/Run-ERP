"""Satış faturası ile satış siparişi çoklu bağlantı tablosu."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesInvoiceOrderLink(TenantBase):
    __tablename__ = "sales_invoice_order_links"
    __table_args__ = (UniqueConstraint("sales_invoice_id", "sales_order_id", name="uq_invoice_order_link"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    sales_invoice_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_invoice_headers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sales_order_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_order_headers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )

    invoice: Mapped["SalesInvoiceHeader"] = relationship(
        "SalesInvoiceHeader",
        back_populates="invoice_order_links",
    )
    order: Mapped["SalesOrderHeader"] = relationship("SalesOrderHeader")
