from __future__ import annotations

import uuid

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.bank_account import BankAccount
from app.models.finance.branch import Branch
from app.models.finance.cash_journal import CashJournal
from app.models.finance.gl_account import GlAccount
from app.models.finance.kasa_currency_adaptation import KasaCurrencyAdaptation
from app.schemas.accounting import (
    BankAccountCreate,
    BranchCreate,
    BranchUpdate,
    CashJournalCreate,
)


def _kasa_codes_match(adapt_kasa: str, journal: str) -> bool:
    a = adapt_kasa.strip()
    j = journal.strip()
    if a == j:
        return True
    a_norm = a.lstrip("0") or "0"
    j_norm = j.lstrip("0") or "0"
    return a_norm == j_norm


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

        b = Branch(
            code=code,
            name=body.name.strip(),
            is_active=body.is_active,
            is_default=make_default,
            sort_order=body.sort_order,
            description=(body.description.strip() if body.description else None),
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

    async def resolve_cash_journal_gl(
        self,
        company_code: str,
        journal_number: str,
        currency_code: str,
    ) -> tuple[GlAccount, KasaCurrencyAdaptation]:
        cc = company_code.strip()[:10]
        jn = journal_number.strip()
        cur = currency_code.strip().upper()[:3]
        stmt = select(KasaCurrencyAdaptation).where(
            KasaCurrencyAdaptation.company_code == cc,
            KasaCurrencyAdaptation.currency_label == cur,
        )
        result = await self._session.execute(stmt)
        rows = list(result.scalars().all())
        if not rows:
            raise ValueError(
                "Bu şirket kodu ve para birimi için kasa uyarlamasında kayıt yok. "
                "Önce ilgili satırı kasa uyarlamalarına ekleyin.",
            )
        row: KasaCurrencyAdaptation | None = None
        for r in rows:
            if _kasa_codes_match(r.kasa_code, jn):
                row = r
                break
        if row is None:
            raise ValueError(
                "Seçilen kasa numarası, kasa uyarlamalarındaki kasa kodu ile eşleşmiyor. "
                "Numaraların aynı olduğundan emin olun.",
            )
        acc_num = row.account_number.strip()
        if not acc_num:
            raise ValueError("Kasa uyarlamasında hesap numarası boş.")
        gl_stmt = select(GlAccount).where(
            or_(GlAccount.code == acc_num, func.trim(GlAccount.code) == acc_num),
            GlAccount.is_active.is_(True),
        )
        gl = (await self._session.execute(gl_stmt)).scalar_one_or_none()
        if not gl:
            inactive = (
                await self._session.execute(
                    select(GlAccount).where(
                        or_(GlAccount.code == acc_num, func.trim(GlAccount.code) == acc_num),
                    ),
                )
            ).scalar_one_or_none()
            if inactive and not inactive.is_active:
                raise ValueError(
                    f"Hesap planında '{acc_num}' hesabı pasif. Hesap planından hesabı aktifleştirin.",
                )
            raise ValueError(f"Hesap planında '{acc_num}' hesabı bulunamadı veya pasif.")
        return gl, row

    async def create_cash_journal(self, body: CashJournalCreate) -> CashJournal:
        cc = body.company_code.strip()[:4]
        jn = body.journal_number.strip()[:4]
        ccy = body.currency_code.strip().upper()[:3]
        if len(ccy) != 3:
            raise ValueError("Para birimi üç karakter olmalıdır.")
        gl, _ada = await self.resolve_cash_journal_gl(cc, jn, ccy)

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
            gl_account_id=gl.id,
            is_active=body.is_active,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row
