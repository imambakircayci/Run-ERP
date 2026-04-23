"""İş ortağı (Partner / cari) kayıtları — tenant şemasında saklanır.

Veri izolasyonu: İstekte ``X-Tenant-ID`` başlığı ile tenant çözülür; oturum
``SET search_path TO "<tenant_schema>", public`` ile ayarlanır (bkz. ``get_tenant_session``).
Her tenant kendi PostgreSQL şemasındaki ``partners`` tablosunu görür; şemalar birbirine karışmaz.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Boolean, DateTime, Numeric, String, Text, func, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class Partner(TenantBase):
    """Partner (cari) ana kartı — spec’teki Partner yapısının çekirdeği + JSONB uzantılar."""

    __tablename__ = "partners"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    partner_type: Mapped[str] = mapped_column(String(20), nullable=False)  # ORGANIZATION | PERSON
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="ACTIVE")  # ACTIVE | PASSIVE

    legal_name: Mapped[str | None] = mapped_column(String(512), nullable=True)
    first_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    last_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    search_name: Mapped[str | None] = mapped_column(String(512), nullable=True)
    group_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    tags: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    country: Mapped[str] = mapped_column(String(2), nullable=False)
    tax_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    tax_office: Mapped[str | None] = mapped_column(String(255), nullable=True)
    mersis_no: Mapped[str | None] = mapped_column(String(32), nullable=True)
    trade_registry_no: Mapped[str | None] = mapped_column(String(64), nullable=True)

    phone1: Mapped[str | None] = mapped_column(String(64), nullable=True)
    phone2: Mapped[str | None] = mapped_column(String(64), nullable=True)
    email1: Mapped[str | None] = mapped_column(String(255), nullable=True)
    email2: Mapped[str | None] = mapped_column(String(255), nullable=True)
    website: Mapped[str | None] = mapped_column(String(512), nullable=True)

    addresses: Mapped[list[Any]] = mapped_column(JSONB, nullable=False)
    contacts: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))

    all_branches: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"),
    )

    is_customer: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_supplier: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_personnel: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    customer_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    supplier_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)

    credit_limit: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    credit_limit_currency: Mapped[str] = mapped_column(String(3), nullable=False, default="TRY", server_default=text("'TRY'"))
    credit_blocked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
