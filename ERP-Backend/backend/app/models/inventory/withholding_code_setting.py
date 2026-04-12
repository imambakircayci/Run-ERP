"""Kiracı başına etkinleştirilmiş tevkifat kodları."""
from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class WithholdingCodeSetting(TenantBase):
    """Her kod için bir satır; is_enabled=True ise malzeme formunda listelenir."""

    __tablename__ = "withholding_code_settings"

    code: Mapped[str] = mapped_column(String(10), primary_key=True)
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
