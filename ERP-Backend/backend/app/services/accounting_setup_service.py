from __future__ import annotations

import uuid

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.bank_account import BankAccount
from app.models.finance.branch import Branch
from app.models.finance.cash_journal import CashJournal
from app.models.finance.gl_account import GlAccount
from app.schemas.accounting import (
    BankAccountCreate,
    BranchCreate,
    BranchUpdate,
    CashJournalCreate,
)


class AccountingSetupService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_branches(self) -> list[Branch]:
        stmt = select(Branch).order_by(Branch.sort_order, Branch.code)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_default_branch(self) -> Branch | None:
        stmt = (
            select(Branch)
            .where(Branch.is_default.is_(True), Branch.is_active.is_(True))
            .order_by(Branch.sort_order, Branch.code)
            .limit(1)
        )
        r = await self._session.execute(stmt)
        row = r.scalar_one_or_none()
        if row:
            return row
        stmt2 = select(Branch).where(Branch.is_active.is_(True)).order_by(Branch.sort_order, Branch.code).limit(1)
        return (await self._session.execute(stmt2)).scalar_one_or_none()

    async def _clear_default_except(self, keep_id: uuid.UUID | None) -> None:
        q = update(Branch).values(is_default=False)
        if keep_id is not None:
            q = q.where(Branch.id != keep_id)
        await self._session.execute(q)

    async def create_branch(self, body: BranchCreate) -> Branch:
        code = body.code.strip().upper()
        stmt = select(Branch).where(Branch.code == code)
        r = await self._session.execute(stmt)
        if r.scalar_one_or_none():
            raise ValueError(f"Şube kodu zaten var: {code}")

        total = int(await self._session.scalar(select(func.count()).select_from(Branch)) or 0)
        make_default = body.is_default or total == 0

        if make_default:
            await self._clear_default_except(None)

        def _clean(v: str | None) -> str | None:
            return v.strip() or None if isinstance(v, str) else v

        b = Branch(
            code=code,
            name=body.name.strip(),
            is_active=body.is_active,
            is_default=make_default,
            sort_order=body.sort_order,
            description=(body.description.strip() if body.description else None),
            legal_name=_clean(body.legal_name),
            tax_office=_clean(body.tax_office),
            address_line=_clean(body.address_line),
            city=_clean(body.city),
            district=_clean(body.district),
            postal_code=_clean(body.postal_code),
            country=(body.country.strip().upper()[:2] if body.country and body.country.strip() else None),
        )
        self._session.add(b)
        await self._session.flush()
        await self._session.refresh(b)
        return b

    async def update_branch(self, branch_id: uuid.UUID, body: BranchUpdate) -> Branch:
        b = await self._session.get(Branch, branch_id)
        if not b:
            raise ValueError("Şube bulunamadı.")
        if body.name is not None:
            b.name = body.name.strip()
        if body.is_active is not None:
            b.is_active = body.is_active
        if body.sort_order is not None:
            b.sort_order = body.sort_order
        if body.description is not None:
            b.description = body.description.strip() or None
        for attr in ("legal_name", "tax_office", "address_line", "city", "district", "postal_code"):
            val = getattr(body, attr)
            if val is not None:
                setattr(b, attr, val.strip() or None)
        if body.country is not None:
            b.country = body.country.strip().upper()[:2] or None
        if body.is_default is True:
            await self._clear_default_except(b.id)
            b.is_default = True
        elif body.is_default is False and b.is_default:
            b.is_default = False
            others = await self._session.execute(
                select(Branch).where(Branch.id != b.id, Branch.is_active.is_(True)),
            )
            rest = list(others.scalars().all())
            if rest:
                pick = min(rest, key=lambda x: (x.sort_order, x.code))
                pick.is_default = True
            else:
                b.is_default = True
        await self._session.flush()
        await self._session.refresh(b)
        return b

    async def list_bank_accounts(self) -> list[BankAccount]:
        stmt = select(BankAccount).order_by(BankAccount.code)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def create_bank_account(self, body: BankAccountCreate) -> BankAccount:
        if body.gl_account_id is not None:
            gl = await self._session.get(GlAccount, body.gl_account_id)
            if not gl or not gl.is_active:
                raise ValueError("Geçersiz veya pasif GL hesabı.")
        code = body.code.strip()
        stmt = select(BankAccount).where(BankAccount.code == code)
        r = await self._session.execute(stmt)
        if r.scalar_one_or_none():
            raise ValueError(f"Banka hesap kodu zaten var: {code}")
        br = await self._session.get(Branch, body.branch_id)
        if not br or not br.is_active:
            raise ValueError("Şube bulunamadı veya pasif.")
        row = BankAccount(
            branch_id=body.branch_id,
            code=code,
            name=body.name.strip(),
            gl_account_id=body.gl_account_id,
            iban=body.iban.strip() if body.iban else None,
            bank_name=body.bank_name,
            bank_branch_name=body.bank_branch_name,
            bank_branch_code=body.bank_branch_code,
            account_number=body.account_number,
            swift_bic=body.swift_bic,
            currency_code=body.currency_code,
            notes=body.notes,
            is_active=body.is_active,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def list_cash_journals(self) -> list[CashJournal]:
        stmt = select(CashJournal).order_by(
            CashJournal.company_code,
            CashJournal.journal_number,
            CashJournal.currency_code,
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def create_cash_journal(self, body: CashJournalCreate) -> CashJournal:
        cc = body.company_code.strip()[:4]
        jn = body.journal_number.strip()[:4]
        ccy = body.currency_code.strip().upper()[:3]
        if len(ccy) != 3:
            raise ValueError("Para birimi üç karakter olmalıdır.")

        stmt = select(CashJournal).where(
            CashJournal.company_code == cc,
            CashJournal.journal_number == jn,
            CashJournal.currency_code == ccy,
        )
        r = await self._session.execute(stmt)
        if r.scalar_one_or_none():
            raise ValueError("Bu şirket, kasa numarası ve para birimiyle kayıt zaten var.")

        br = await self._session.get(Branch, body.branch_id)
        if not br or not br.is_active:
            raise ValueError("Şube bulunamadı veya pasif.")

        row = CashJournal(
            branch_id=body.branch_id,
            company_code=cc,
            journal_number=jn,
            currency_code=ccy,
            name=body.name.strip()[:255],
            gl_account_id=None,
            is_active=body.is_active,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row
