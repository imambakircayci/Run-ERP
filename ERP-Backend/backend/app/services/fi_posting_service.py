"""Muhasebe post kuralları: dönem, denge, belge numarası."""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from datetime import date
from decimal import Decimal

from app.models.finance.fi_universal_journal_line import FiUniversalJournalLine
from app.models.finance.gl_account import GlAccount


class FiPostingService:
    @staticmethod
    def fiscal_year_and_period(posting_date: date) -> tuple[int, int]:
        return posting_date.year, posting_date.month

    @staticmethod
    def assert_local_currency_balanced(lines: Iterable[FiUniversalJournalLine]) -> None:
        debit = Decimal("0")
        credit = Decimal("0")
        for line in lines:
            if line.dc_indicator == "B":
                debit += line.amount_local
            elif line.dc_indicator == "A":
                credit += line.amount_local
            else:
                raise ValueError("dc_indicator yalnızca B veya A olabilir.")
        if debit != credit:
            raise ValueError(
                f"Yerel para borç/alacak dengesi yok: borç={debit}, alacak={credit}.",
            )

    @staticmethod
    def assert_gl_postable(account: GlAccount) -> None:
        if not account.is_active:
            raise ValueError(f"Hesap pasif: {account.code}")
        if not account.is_postable:
            raise ValueError(f"Hesaba post edilemez (grup hesabı olabilir): {account.code}")

    @staticmethod
    def generate_document_no(*, fiscal_year: int) -> str:
        return f"FI-{fiscal_year}-{uuid.uuid4().hex[:10].upper()}"
