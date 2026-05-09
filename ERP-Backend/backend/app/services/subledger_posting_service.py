"""Kasa, banka ve cari alt deftere yönelik fiş üretimi."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.bank_account import BankAccount
from app.models.finance.cash_journal import CashJournal
from app.models.finance.gl_account import GlAccount
from app.schemas.accounting import (
    BankPostingRequest,
    CashPostingRequest,
    FiManualDocumentCreate,
    FiManualLineCreate,
    PartnerSubledgerPostingRequest,
)
from app.services.fi_document_service import FiDocumentService
from app.services.fi_posting_service import FiPostingService


def _local_amount(amount_doc: Decimal, fx_rate: Decimal) -> Decimal:
    return (amount_doc * fx_rate).quantize(Decimal("0.0001"))


class SubledgerPostingService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._fi = FiDocumentService(session)

    async def post_cash(self, body: CashPostingRequest, *, user_id: uuid.UUID | None) -> uuid.UUID:
        cash = await self._session.get(CashJournal, body.cash_journal_id)
        if not cash or not cash.is_active:
            raise ValueError("Kasa defteri bulunamadı veya pasif.")
        counter = await self._session.get(GlAccount, body.counterparty_gl_account_id)
        if not counter:
            raise ValueError("Karşı hesap bulunamadı.")
        FiPostingService.assert_gl_postable(counter)
        cash_gl = await self._session.get(GlAccount, cash.gl_account_id)
        if not cash_gl:
            raise ValueError(
                "Kasa defterinde muhasebe hesabı tanımlı değil; muhasebe mahsup fişi üretilemez.",
            )
        FiPostingService.assert_gl_postable(cash_gl)

        amt_loc = _local_amount(body.amount_doc, body.fx_rate)
        cur = body.document_currency_code.upper()
        lcur = body.local_currency_code.upper()

        if body.kind == "receipt":
            dc_cash, dc_counter = "B", "A"
            doc_type = "CASH_RECEIPT"
        else:
            dc_cash, dc_counter = "A", "B"
            doc_type = "CASH_PAYMENT"

        lines = [
            FiManualLineCreate(
                line_no=1,
                gl_account_id=cash_gl.id,
                dc_indicator=dc_cash,
                amount_doc=body.amount_doc,
                document_currency_code=cur,
                fx_rate=body.fx_rate,
                amount_local=amt_loc,
                local_currency_code=lcur,
                line_text=body.line_text_cash or ("Kasa" if body.kind == "receipt" else "Kasa ödeme"),
                reference_no=body.reference_no,
                cash_journal_id=body.cash_journal_id,
                partner_id=body.partner_id,
                partner_role=body.partner_role,
            ),
            FiManualLineCreate(
                line_no=2,
                gl_account_id=counter.id,
                dc_indicator=dc_counter,
                amount_doc=body.amount_doc,
                document_currency_code=cur,
                fx_rate=body.fx_rate,
                amount_local=amt_loc,
                local_currency_code=lcur,
                line_text=body.line_text_counterparty or "Karşı hesap",
                reference_no=body.reference_no,
                partner_id=body.partner_id,
                partner_role=body.partner_role,
            ),
        ]

        doc_in = FiManualDocumentCreate(
            document_type=doc_type,
            branch_id=body.branch_id,
            posting_date=body.posting_date,
            currency_code=cur,
            local_currency_code=lcur,
            header_text=body.header_text,
            reference_no=body.reference_no,
            source_module="CASH",
            lines=lines,
        )
        doc = await self._fi.create_manual_draft(doc_in, user_id=user_id)
        await self._fi.post_document(doc.id)
        return doc.id

    async def post_bank(self, body: BankPostingRequest, *, user_id: uuid.UUID | None) -> uuid.UUID:
        bank = await self._session.get(BankAccount, body.bank_account_id)
        if not bank or not bank.is_active:
            raise ValueError("Banka hesabı bulunamadı veya pasif.")
        counter = await self._session.get(GlAccount, body.counterparty_gl_account_id)
        if not counter:
            raise ValueError("Karşı hesap bulunamadı.")
        FiPostingService.assert_gl_postable(counter)
        bank_gl = await self._session.get(GlAccount, bank.gl_account_id)
        if not bank_gl:
            raise ValueError(
                "Banka hesabında muhasebe hesabı tanımlı değil; muhasebe mahsup fişi üretilemez.",
            )
        FiPostingService.assert_gl_postable(bank_gl)

        amt_loc = _local_amount(body.amount_doc, body.fx_rate)
        cur = body.document_currency_code.upper()
        lcur = body.local_currency_code.upper()

        if body.kind == "receipt":
            dc_bank, dc_counter = "B", "A"
            doc_type = "BANK_RECEIPT"
        else:
            dc_bank, dc_counter = "A", "B"
            doc_type = "BANK_PAYMENT"

        lines = [
            FiManualLineCreate(
                line_no=1,
                gl_account_id=bank_gl.id,
                dc_indicator=dc_bank,
                amount_doc=body.amount_doc,
                document_currency_code=cur,
                fx_rate=body.fx_rate,
                amount_local=amt_loc,
                local_currency_code=lcur,
                line_text=body.line_text_bank or ("Banka tahsilat" if body.kind == "receipt" else "Banka ödeme"),
                reference_no=body.reference_no,
                bank_account_id=body.bank_account_id,
                partner_id=body.partner_id,
                partner_role=body.partner_role,
            ),
            FiManualLineCreate(
                line_no=2,
                gl_account_id=counter.id,
                dc_indicator=dc_counter,
                amount_doc=body.amount_doc,
                document_currency_code=cur,
                fx_rate=body.fx_rate,
                amount_local=amt_loc,
                local_currency_code=lcur,
                line_text=body.line_text_counterparty or "Karşı hesap",
                reference_no=body.reference_no,
                partner_id=body.partner_id,
                partner_role=body.partner_role,
            ),
        ]

        doc_in = FiManualDocumentCreate(
            document_type=doc_type,
            branch_id=body.branch_id,
            posting_date=body.posting_date,
            currency_code=cur,
            local_currency_code=lcur,
            header_text=body.header_text,
            reference_no=body.reference_no,
            source_module="BANK",
            lines=lines,
        )
        doc = await self._fi.create_manual_draft(doc_in, user_id=user_id)
        await self._fi.post_document(doc.id)
        return doc.id

    async def post_partner(self, body: PartnerSubledgerPostingRequest, *, user_id: uuid.UUID | None) -> uuid.UUID:
        counter = await self._session.get(GlAccount, body.counterparty_gl_account_id)
        if not counter:
            raise ValueError("Cari kontrol hesabı bulunamadı.")
        FiPostingService.assert_gl_postable(counter)

        if body.cash_journal_id:
            cash = await self._session.get(CashJournal, body.cash_journal_id)
            if not cash or not cash.is_active:
                raise ValueError("Kasa defteri bulunamadı veya pasif.")
            liquid_gl = await self._session.get(GlAccount, cash.gl_account_id)
            source_mod = "CASH"
            cash_id = body.cash_journal_id
            bank_id = None
        else:
            bank = await self._session.get(BankAccount, body.bank_account_id)  # type: ignore[arg-type]
            if not bank or not bank.is_active:
                raise ValueError("Banka hesabı bulunamadı veya pasif.")
            liquid_gl = await self._session.get(GlAccount, bank.gl_account_id)
            source_mod = "BANK"
            cash_id = None
            bank_id = body.bank_account_id

        if not liquid_gl:
            raise ValueError(
                "Seçilen kasa veya banka için muhasebe hesabı tanımlı değil; cari mahsup fişi üretilemez.",
            )
        FiPostingService.assert_gl_postable(liquid_gl)

        amt_loc = _local_amount(body.amount_doc, body.fx_rate)
        cur = body.document_currency_code.upper()
        lcur = body.local_currency_code.upper()

        if body.kind == "receipt_from_customer":
            dc_liquid, dc_counter = "B", "A"
            doc_type = "PARTNER_RECEIPT"
        else:
            dc_liquid, dc_counter = "A", "B"
            doc_type = "PARTNER_PAYMENT"

        lines = [
            FiManualLineCreate(
                line_no=1,
                gl_account_id=liquid_gl.id,
                dc_indicator=dc_liquid,
                amount_doc=body.amount_doc,
                document_currency_code=cur,
                fx_rate=body.fx_rate,
                amount_local=amt_loc,
                local_currency_code=lcur,
                line_text="Kasa/banka",
                reference_no=body.reference_no,
                cash_journal_id=cash_id,
                bank_account_id=bank_id,
            ),
            FiManualLineCreate(
                line_no=2,
                gl_account_id=counter.id,
                dc_indicator=dc_counter,
                amount_doc=body.amount_doc,
                document_currency_code=cur,
                fx_rate=body.fx_rate,
                amount_local=amt_loc,
                local_currency_code=lcur,
                line_text="Cari hesap",
                reference_no=body.reference_no,
                partner_id=body.partner_id,
                partner_role=body.partner_role,
            ),
        ]

        doc_in = FiManualDocumentCreate(
            document_type=doc_type,
            branch_id=body.branch_id,
            posting_date=body.posting_date,
            currency_code=cur,
            local_currency_code=lcur,
            header_text=body.header_text,
            reference_no=body.reference_no,
            source_module=source_mod,
            lines=lines,
        )
        doc = await self._fi.create_manual_draft(doc_in, user_id=user_id)
        await self._fi.post_document(doc.id)
        return doc.id
