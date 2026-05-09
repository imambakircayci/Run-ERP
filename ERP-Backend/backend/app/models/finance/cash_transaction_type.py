"""Kasa işlem türleri (sabit / genişletilebilir)."""

from __future__ import annotations

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class CashTransactionTypeRow(TenantBase):
    __tablename__ = "cash_transaction_types"

    cash_trans_type_num: Mapped[str] = mapped_column(String(4), primary_key=True)
    cash_trans_type: Mapped[str] = mapped_column(String(120), nullable=False)
    dc_indicator: Mapped[str] = mapped_column(String(1), nullable=False)
