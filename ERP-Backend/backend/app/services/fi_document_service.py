from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.branch import Branch
from app.models.finance.fi_document import FiDocument
from app.models.finance.fi_universal_journal_line import FiUniversalJournalLine
from app.models.finance.gl_account import GlAccount
from app.repositories.fi_document_repository import FiDocumentRepository
from app.repositories.gl_account_repository import GlAccountRepository
from app.schemas.accounting import FiDocumentResponse, FiManualDocumentCreate, FiUniversalJournalLineResponse
from app.services.fi_posting_service import FiPostingService


class FiDocumentService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = FiDocumentRepository(session)
        self._gl_repo = GlAccountRepository(session)

    async def _get_branch(self, branch_id: uuid.UUID) -> Branch | None:
        return await self._session.get(Branch, branch_id)

    async def create_manual_draft(
        self,
        body: FiManualDocumentCreate,
        *,
        user_id: uuid.UUID | None,
    ) -> FiDocument:
        branch = await self._get_branch(body.branch_id)
        if not branch:
            raise ValueError("Şube bulunamadı.")
        if not branch.is_active:
            raise ValueError("Şube pasif.")

        fy, period = FiPostingService.fiscal_year_and_period(body.posting_date)
        doc = FiDocument(
            document_type=body.document_type.strip(),
            branch_id=body.branch_id,
            posting_date=body.posting_date,
            document_date=body.document_date,
            fiscal_year=fy,
            posting_period=period,
            currency_code=body.currency_code.upper(),
            local_currency_code=body.local_currency_code.upper(),
            header_text=body.header_text,
            reference_no=body.reference_no,
            source_module=body.source_module,
            source_document_id=body.source_document_id,
            status="draft",
            created_by=user_id,
        )
        self._session.add(doc)
        await self._session.flush()

        for line_in in body.lines:
            gl_acc = await self._gl_repo.get_by_id(line_in.gl_account_id)
            if not gl_acc:
                raise ValueError(f"Hesap bulunamadı: {line_in.gl_account_id}")
            FiPostingService.assert_gl_postable(gl_acc)

            pdate = line_in.posting_date or body.posting_date
            line = FiUniversalJournalLine(
                fi_document_id=doc.id,
                line_no=line_in.line_no,
                branch_id=body.branch_id,
                gl_account_id=gl_acc.id,
                gl_account_code=gl_acc.code,
                dc_indicator=line_in.dc_indicator,
                amount_doc=line_in.amount_doc,
                document_currency_code=line_in.document_currency_code.upper(),
                fx_rate=line_in.fx_rate,
                amount_local=line_in.amount_local,
                local_currency_code=line_in.local_currency_code.upper(),
                line_text=line_in.line_text.strip(),
                reference_no=line_in.reference_no,
                posting_date=pdate,
                ledger=line_in.ledger.strip() if line_in.ledger else "0L",
                partner_id=line_in.partner_id,
                partner_role=line_in.partner_role,
                bank_account_id=line_in.bank_account_id,
                cash_journal_id=line_in.cash_journal_id,
                cost_center_id=line_in.cost_center_id,
                special_code_id=line_in.special_code_id,
                source_module=line_in.source_module,
                source_document_id=line_in.source_document_id,
                source_line_id=line_in.source_line_id,
                open_item_managed=line_in.open_item_managed,
                tax_code=line_in.tax_code,
                tax_base_amount=line_in.tax_base_amount,
                withholding_code=line_in.withholding_code,
                created_by=user_id,
            )
            self._session.add(line)

        await self._session.flush()
        await self._session.refresh(doc)
        return doc

    async def get_document_detail(self, doc_id: uuid.UUID) -> FiDocumentResponse | None:
        doc = await self._repo.get_with_lines(doc_id)
        if not doc:
            return None
        lines_sorted = sorted(doc.lines, key=lambda x: x.line_no)
        return FiDocumentResponse(
            id=doc.id,
            document_no=doc.document_no,
            document_type=doc.document_type,
            source_module=doc.source_module,
            source_document_id=doc.source_document_id,
            branch_id=doc.branch_id,
            posting_date=doc.posting_date,
            document_date=doc.document_date,
            fiscal_year=doc.fiscal_year,
            posting_period=doc.posting_period,
            currency_code=doc.currency_code,
            local_currency_code=doc.local_currency_code,
            header_text=doc.header_text,
            reference_no=doc.reference_no,
            status=doc.status,
            reversal_of_id=doc.reversal_of_id,
            created_by=doc.created_by,
            created_at=doc.created_at,
            lines=[FiUniversalJournalLineResponse.model_validate(x) for x in lines_sorted],
        )

    async def list_documents(
        self,
        *,
        status: str | None = None,
        skip: int = 0,
        limit: int = 100,
    ) -> list[FiDocumentResponse]:
        rows = await self._repo.list_by_status(status=status, skip=skip, limit=limit)
        out: list[FiDocumentResponse] = []
        for doc in rows:
            detail = await self.get_document_detail(doc.id)
            if detail:
                out.append(detail)
        return out

    async def post_document(self, doc_id: uuid.UUID) -> FiDocument:
        doc = await self._repo.get_with_lines(doc_id)
        if not doc:
            raise ValueError("Belge bulunamadı.")
        if doc.status != "draft":
            raise ValueError("Yalnızca taslak belgeler post edilebilir.")
        if not doc.lines:
            raise ValueError("Belgede satır yok.")
        for line in doc.lines:
            gl_acc = await self._gl_repo.get_by_id(line.gl_account_id)
            if not gl_acc:
                raise ValueError("Satırda geçersiz hesap.")
            FiPostingService.assert_gl_postable(gl_acc)
        FiPostingService.assert_local_currency_balanced(doc.lines)
        if not doc.document_no:
            doc.document_no = FiPostingService.generate_document_no(fiscal_year=doc.fiscal_year)
        doc.status = "posted"
        await self._session.flush()
        await self._session.refresh(doc)
        return doc

    async def _has_posted_reversal(self, original_id: uuid.UUID) -> bool:
        stmt = select(FiDocument.id).where(
            FiDocument.reversal_of_id == original_id,
            FiDocument.status == "posted",
        ).limit(1)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none() is not None

    async def reverse_document(
        self,
        original_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None,
        posting_date: date | None = None,
    ) -> FiDocument:
        original = await self._repo.get_with_lines(original_id)
        if not original:
            raise ValueError("Belge bulunamadı.")
        if original.status != "posted":
            raise ValueError("Yalnızca post edilmiş belgeler terslenebilir.")
        if await self._has_posted_reversal(original_id):
            raise ValueError("Bu belge için zaten post edilmiş bir ters kayıt var.")

        rev_date = posting_date or date.today()
        fy, period = FiPostingService.fiscal_year_and_period(rev_date)

        rev_doc = FiDocument(
            document_type="REVERSAL",
            branch_id=original.branch_id,
            posting_date=rev_date,
            document_date=rev_date,
            fiscal_year=fy,
            posting_period=period,
            currency_code=original.currency_code,
            local_currency_code=original.local_currency_code,
            header_text=f"Ters kayıt: {original.document_no or original.id}",
            reference_no=original.reference_no,
            source_module="FI",
            source_document_id=original.id,
            status="draft",
            reversal_of_id=original.id,
            created_by=user_id,
        )
        self._session.add(rev_doc)
        await self._session.flush()

        for line in sorted(original.lines, key=lambda x: x.line_no):
            new_dc = "A" if line.dc_indicator == "B" else "B"
            rev_line = FiUniversalJournalLine(
                fi_document_id=rev_doc.id,
                line_no=line.line_no,
                branch_id=line.branch_id,
                gl_account_id=line.gl_account_id,
                gl_account_code=line.gl_account_code,
                dc_indicator=new_dc,
                amount_doc=line.amount_doc,
                document_currency_code=line.document_currency_code,
                fx_rate=line.fx_rate,
                amount_local=line.amount_local,
                local_currency_code=line.local_currency_code,
                line_text=f"Ters: {line.line_text}",
                reference_no=line.reference_no,
                posting_date=rev_date,
                ledger=line.ledger,
                partner_id=line.partner_id,
                partner_role=line.partner_role,
                bank_account_id=line.bank_account_id,
                cash_journal_id=line.cash_journal_id,
                cost_center_id=line.cost_center_id,
                special_code_id=line.special_code_id,
                source_module=line.source_module,
                source_document_id=line.source_document_id,
                source_line_id=line.source_line_id,
                open_item_managed=line.open_item_managed,
                tax_code=line.tax_code,
                tax_base_amount=line.tax_base_amount,
                withholding_code=line.withholding_code,
                created_by=user_id,
            )
            self._session.add(rev_line)

        await self._session.flush()
        await self.post_document(rev_doc.id)
        original.status = "reversed"
        await self._session.flush()
        await self._session.refresh(rev_doc)
        return rev_doc
