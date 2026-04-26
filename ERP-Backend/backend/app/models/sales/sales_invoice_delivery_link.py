"""Satış faturası ile teslimat (irsaliye) çoklu bağlantı tablosu."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase


class SalesInvoiceDeliveryLink(TenantBase):
    __tablename__ = "sales_invoice_delivery_links"
    __table_args__ = (UniqueConstraint("sales_invoice_id", "sales_delivery_id", name="uq_invoice_delivery_link"),)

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
    sales_delivery_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sales_delivery_headers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )

    invoice: Mapped["SalesInvoiceHeader"] = relationship(
        "SalesInvoiceHeader",
        back_populates="invoice_delivery_links",
    )
    delivery: Mapped["SalesDeliveryHeader"] = relationship(
        "SalesDeliveryHeader",
        back_populates="invoice_delivery_links",
    )
