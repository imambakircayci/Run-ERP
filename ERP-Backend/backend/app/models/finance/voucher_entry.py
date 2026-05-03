"""KOBİ fiş girişi — BKPF/BSEG benzeri; fi_documents tablosundan bağımsız."""

from __future__ import annotations

import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    Time,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import TenantBase

if TYPE_CHECKING:
    pass


class VoucherEntryHeader(TenantBase):
    """SAP FI BKPF benzeri: belge başlığı — belge türü, seri, tutar, cari/kasa/banka bağlamı burada."""

    __tablename__ = "voucher_entry_headers"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("branches.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    voucher_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="DRAFT", index=True)

    series_code: Mapped[str] = mapped_column(String(4), nullable=False)
    document_number_10: Mapped[str | None] = mapped_column(String(10), nullable=True, index=True)
    fiscal_year: Mapped[int] = mapped_column(Integer, nullable=False, index=True)

    document_date: Mapped[date] = mapped_column(Date, nullable=False)
    document_time: Mapped[time | None] = mapped_column(Time, nullable=True)

    currency_code: Mapped[str] = mapped_column(String(3), nullable=False)
    fx_rate: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False, default=Decimal("1"))
    amount_local: Mapped[Decimal] = mapped_column(Numeric(23, 2), nullable=False)

    partner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    counterparty_partner_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    cash_journal_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("cash_journals.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    bank_account_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bank_accounts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    counter_bank_account_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bank_accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    expense_settlement_type: Mapped[str | None] = mapped_column(String(20), nullable=True)

    virman_from_bank: Mapped[bool | None] = mapped_column(nullable=True)

    header_text: Mapped[str | None] = mapped_column(Text, nullable=True)

    cash_trans_type_num: Mapped[str | None] = mapped_column(String(4), nullable=True)
    dc_indicator: Mapped[str | None] = mapped_column(String(1), nullable=True)

    user_bank_company_code: Mapped[str | None] = mapped_column(String(4), nullable=True)
    user_bank_bankcode: Mapped[str | None] = mapped_column(String(5), nullable=True)
    user_bank_bank: Mapped[str | None] = mapped_column(String(4), nullable=True)
    user_bank_branch: Mapped[str | None] = mapped_column(String(5), nullable=True)
    user_bank_acc_num: Mapped[str | None] = mapped_column(String(34), nullable=True)
    bank_counterparty_label: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # SUPPLIER_PURCHASE_INVOICE (PI) — satınalma faturası alacak kaydı için ek alanlar.
    # Diğer voucher türlerinde NULL kalır; raporlamada satınalma faturalarını ayırt etmek
    # ve fatura/vade/KDV özetini bir araya koymak içindir.
    supplier_invoice_no: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    supplier_invoice_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    supplier_invoice_doc_kind: Mapped[str | None] = mapped_column(String(20), nullable=True)
    payment_term_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    taxable_amount: Mapped[Decimal | None] = mapped_column(Numeric(23, 2), nullable=True)
    # KDV / ÖTV burada **oran (%)** olarak saklanır; brüt = matrah × (1 + (KDV+ÖTV)/100).
    vat_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    otv_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    gross_amount: Mapped[Decimal | None] = mapped_column(Numeric(23, 2), nullable=True)
    linked_purchase_receipt_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
        index=True,
    )

    created_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    lines: Mapped[list["VoucherEntryLine"]] = relationship(
        "VoucherEntryLine",
        back_populates="header",
        cascade="all, delete-orphan",
        order_by="VoucherEntryLine.line_no",
    )


class VoucherEntryLine(TenantBase):
    """SAP FI BSEG benzeri: belge kalemi — başlıkta olmayan belge türü; tutar/açıklama satır bazında."""

    __tablename__ = "voucher_entry_lines"
    __table_args__ = (UniqueConstraint("header_id", "line_no", name="uq_voucher_line_no"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    header_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("voucher_entry_headers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    line_no: Mapped[int] = mapped_column(Integer, nullable=False)
    description: Mapped[str | None] = mapped_column(String(512), nullable=True)
    vat_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    amount_local: Mapped[Decimal] = mapped_column(Numeric(23, 2), nullable=False)
    maturity_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    header: Mapped["VoucherEntryHeader"] = relationship("VoucherEntryHeader", back_populates="lines")
