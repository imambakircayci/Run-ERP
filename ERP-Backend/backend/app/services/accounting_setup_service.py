from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.bank_account import BankAccount
from app.models.finance.branch import Branch
from app.models.finance.cash_journal import CashJournal
from app.models.finance.gl_account import GlAccount
from app.schemas.accounting import (
    BankAccountCreate,
    BranchCreate,
    CashJournalCreate,
)


class AccountingSetupService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_branches(self) -> list[Branch]:
        stmt = select(Branch).order_by(Branch.code)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def create_branch(self, body: BranchCreate) -> Branch:
        code = body.code.strip()
        stmt = select(Branch).where(Branch.code == code)
        r = await self._session.execute(stmt)
        if r.scalar_one_or_none():
            raise ValueError(f"Şube kodu zaten var: {code}")
        b = Branch(code=code, name=body.name.strip(), is_active=body.is_active)
        self._session.add(b)
        await self._session.flush()
        await self._session.refresh(b)
        return b

    async def list_bank_accounts(self) -> list[BankAccount]:
        stmt = select(BankAccount).order_by(BankAccount.code)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def create_bank_account(self, body: BankAccountCreate) -> BankAccount:
        gl = await self._session.get(GlAccount, body.gl_account_id)
        if not gl or not gl.is_active:
            raise ValueError("Geçersiz veya pasif GL hesabı.")
        code = body.code.strip()
        stmt = select(BankAccount).where(BankAccount.code == code)
        r = await self._session.execute(stmt)
        if r.scalar_one_or_none():
            raise ValueError(f"Banka hesap kodu zaten var: {code}")
        if body.branch_id:
            br = await self._session.get(Branch, body.branch_id)
            if not br:
                raise ValueError("Şube bulunamadı.")
        row = BankAccount(
            branch_id=body.branch_id,
            code=code,
            name=body.name.strip(),
            gl_account_id=body.gl_account_id,
            iban=body.iban.strip() if body.iban else None,
            is_active=body.is_active,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def list_cash_journals(self) -> list[CashJournal]:
        stmt = select(CashJournal).order_by(CashJournal.journal_number)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def create_cash_journal(self, body: CashJournalCreate) -> CashJournal:
        gl = await self._session.get(GlAccount, body.gl_account_id)
        if not gl or not gl.is_active:
            raise ValueError("Geçersiz veya pasif GL hesabı.")
        jn = body.journal_number.strip()
        stmt = select(CashJournal).where(CashJournal.journal_number == jn)
        r = await self._session.execute(stmt)
        if r.scalar_one_or_none():
            raise ValueError(f"Kasa numarası zaten var: {jn}")
        if body.branch_id:
            br = await self._session.get(Branch, body.branch_id)
            if not br:
                raise ValueError("Şube bulunamadı.")
        row = CashJournal(
            branch_id=body.branch_id,
            journal_number=jn,
            name=body.name.strip(),
            gl_account_id=body.gl_account_id,
            is_active=body.is_active,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row
