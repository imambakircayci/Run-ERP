"""Tenant başına tek satır satış / paket görünüm ayarları."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class SalesSettings(TenantBase):
    __tablename__ = "sales_settings"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    show_package_components_on_order_screen: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true",
    )
    show_package_components_on_order_output: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
    )
    show_package_components_on_invoice: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false",
    )
    allow_package_component_price_edit: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true",
    )
    allow_cumulative_package_price_edit: Mapped[bool] = mapped_column(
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
