"""Çek (alınan / verilen) — portföy, ibraz, tahsil, karşılıksız, ciro durumları.

Tasarım: claude.ai/design "RUN ERP — Cari & Finans" handoff bundle
(sap/project/app/data.js > checks). Tüm alanlar buradan türetildi:
type, drawer, bank, branch, account, no, issue_date, due_date, amount,
status, deposit_bank, deposit_date, collected_date, endorsed_to, payee,
protested, partial_paid, note.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Numeric, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import TenantBase


class Check(TenantBase):
    """Tek bir çek kaydı.

    Status geçişleri:
        portfoy → ibrazda (deposit_bank, deposit_date set edilir)
        ibrazda → tahsil  (collected_date set edilir)
        ibrazda → karsiliksiz (protested, partial_paid set edilebilir)
        portfoy → ciro   (endorsed_to set edilir; verilen çekler için kullanılmaz)

    `type='alinan'` → müşteriden alınmış çek (drawer = müşteri unvanı).
    `type='verilen'` → kurumun yazdığı çek (drawer = işletme banka hesabı, payee = tedarikçi).
    """

    __tablename__ = "checks"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    # Çek kodu ekran ID'si — UI'da CK-1042 gibi; backend'de tenant scope'unda unique.
    code: Mapped[str] = mapped_column(String(32), nullable=False, index=True)

    # 'alinan' | 'verilen'
    type: Mapped[str] = mapped_column(String(16), nullable=False, index=True)

    # Cari hesapla ilişki — alinan için müşteri, verilen için tedarikçi.
    partner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Keşideci adı (snapshot; partner adı sonradan değişse de çek üstünde kalır).
    drawer: Mapped[str] = mapped_column(String(255), nullable=False)

    # Çek bankası: kod (AKBKT vb.), şube etiketi, hesap & çek numarası.
    bank: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    branch: Mapped[str | None] = mapped_column(String(128), nullable=True)
    account: Mapped[str | None] = mapped_column(String(64), nullable=True)
    no: Mapped[str] = mapped_column(String(32), nullable=False)

    issue_date: Mapped[date] = mapped_column(Date, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)

    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency_code: Mapped[str] = mapped_column(
        String(3),
        nullable=False,
        default="TRY",
        server_default="TRY",
    )

    # portfoy | ibrazda | tahsil | karsiliksiz | ciro
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="portfoy",
        server_default="portfoy",
        index=True,
    )

    # ibrazda → tahsil/karsiliksiz transition fields
    deposit_bank: Mapped[str | None] = mapped_column(String(16), nullable=True)
    deposit_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    collected_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    # karsiliksiz transition
    protested: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
    )
    partial_paid: Mapped[Decimal] = mapped_column(
        Numeric(18, 2),
        nullable=False,
        default=Decimal("0"),
        server_default="0",
    )

    # ciro transition (yalnız alinan)
    endorsed_to: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # verilen çekler için ödenecek tedarikçi adı
    payee: Mapped[str | None] = mapped_column(String(255), nullable=True)

    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )
