"""Yıllık fiş numarası sayacı — tenant başına."""

from __future__ import annotations

from sqlalchemy import BigInteger, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class DocumentNumberSequence(TenantBase):
    """10 haneli sıra satırı: (fiscal_year, series_code) benzersiz.

    KOBİ fiş girişinde belge numarası :func:`allocate_document_number` ile yalnızca
    ``series_code='0000'`` satırından üretilir (mali yıl başına tek artan sayaç).
    Fiş başlığındaki görünen seri (CB/KB/…) burada ayrı tutulmaz.

    İlk değer ``1000000000``: ``last_value`` başlangıçta ``999999999`` kabul edilir,
    ``next`` çağrısında ``last_value + 1`` atanır.
    """

    __tablename__ = "document_number_sequences"
    __table_args__ = (UniqueConstraint("fiscal_year", "series_code", name="uq_doc_seq_year_series"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    fiscal_year: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    series_code: Mapped[str] = mapped_column(String(4), nullable=False, index=True)
    last_value: Mapped[int] = mapped_column(BigInteger, nullable=False, default=999_999_999)
