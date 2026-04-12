from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class GeneralBankCode(Base):
    """Genel banka kodları (public şema). Tenant USER_BANKCODE seçiminde otomatik doldurma için."""

    __tablename__ = "general_bank_codes"
    __table_args__ = {"schema": "public"}

    bankcode: Mapped[str] = mapped_column(String(5), primary_key=True)
    bank: Mapped[str] = mapped_column(String(4), primary_key=True)
    bankdesc: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    bankacc: Mapped[str | None] = mapped_column(String(64), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    checkacc: Mapped[str | None] = mapped_column(String(64), nullable=True)
    swift: Mapped[str | None] = mapped_column(String(11), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
