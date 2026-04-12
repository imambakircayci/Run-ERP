"""KOBİ fiş girişi — fi_documents dışında."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import and_, case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.partner import Partner
from app.models.finance.bank_account import BankAccount
from app.models.finance.branch import Branch
from app.models.finance.cash_journal import CashJournal
from app.models.finance.document_number_sequence import DocumentNumberSequence
from app.models.finance.voucher_entry import VoucherEntryHeader, VoucherEntryLine
from app.schemas.voucher_entry import (
    TotalMoneyIn,
    VoucherEntryCreate,
    VoucherEntryUpdate,
    VoucherLineIn,
)


def _validate_voucher_rules(
    voucher_type: str,
    *,
    partner_id: uuid.UUID | None,
    cash_journal_id: uuid.UUID | None,
    bank_account_id: uuid.UUID | None,
    counter_bank_account_id: uuid.UUID | None,
    expense_settlement_type: str | None,
    virman_from_bank: bool | None,
    cash_trans_type_num: str | None = None,
    user_bank_company_code: str | None = None,
    user_bank_bankcode: str | None = None,
    user_bank_bank: str | None = None,
    user_bank_branch: str | None = None,
    user_bank_acc_num: str | None = None,
) -> None:
    def _user_bank_ok() -> bool:
        return bool(
            user_bank_company_code
            and user_bank_bankcode
            and user_bank_bank
            and user_bank_branch
            and user_bank_acc_num
        )

    if voucher_type in ("PARTNER_DEBIT", "PARTNER_CREDIT"):
        if not partner_id:
            raise ValueError("Cari fişi için partner seçimi zorunludur.")
    elif voucher_type == "CASH_RECEIPT":
        if not cash_journal_id:
            raise ValueError("Kasa fişi için kasa defteri zorunludur.")
        num = (cash_trans_type_num or "").strip()
        if num in ("0001", "0002"):
            pass
        elif num in ("0003", "0004", "0005", "0006"):
            if not partner_id:
                raise ValueError("Bu işlem türü (0003–0006) için cari (partner) seçimi zorunludur.")
        else:
            if not partner_id:
                raise ValueError("Kasa tahsilat için cari ve kasa zorunludur.")
    elif voucher_type == "BANK_PAYMENT":
        num = (cash_trans_type_num or "").strip()
        has_bank = bool(bank_account_id) or _user_bank_ok()
        if num in ("0001", "0002"):
            if not has_bank:
                raise ValueError("Banka fişi için banka satırı veya GL banka hesabı zorunludur.")
        elif num in ("0003", "0004", "0005", "0006"):
            if not partner_id:
                raise ValueError("Bu işlem türü için cari seçimi zorunludur.")
            if not has_bank:
                raise ValueError("Banka satırı veya GL banka hesabı zorunludur.")
        elif num == "0007":
            if not counter_bank_account_id:
                raise ValueError("Bankadan bankaya işlem için karşı banka hesabı zorunludur.")
            if not has_bank:
                raise ValueError("Kaynak banka satırı veya hesabı zorunludur.")
        else:
            if not partner_id:
                raise ValueError("Banka ödemesi için cari zorunludur.")
            if not has_bank:
                raise ValueError(
                    "Banka ödemesi için banka hesabı veya kullanıcı banka satırı (tam anahtar) zorunludur.",
                )
    elif voucher_type == "EXPENSE":
        if not expense_settlement_type:
            raise ValueError("Gider fişi için ödeme kaynağı zorunludur.")
        if expense_settlement_type == "CASH" and not cash_journal_id:
            raise ValueError("Ödeme kaynağı kasa ise kasa seçimi zorunludur.")
        if expense_settlement_type == "BANK" and not bank_account_id and not _user_bank_ok():
            raise ValueError(
                "Ödeme kaynağı banka ise banka hesabı veya kullanıcı banka satırı zorunludur.",
            )
        if expense_settlement_type == "PARTNER" and not partner_id:
            raise ValueError("Ödeme kaynağı cari ise partner zorunludur.")
    elif voucher_type == "VIRMAN_CASH_BANK":
        if not cash_journal_id or not bank_account_id:
            raise ValueError("Virman için kasa ve banka hesabı zorunludur.")
        if virman_from_bank is None:
            raise ValueError("Virman yönü (virman_from_bank) zorunludur.")
        if counter_bank_account_id:
            pass  # reserved for bank-to-bank


async def _ensure_partner_roles_for_fis(
    session: AsyncSession,
    *,
    voucher_type: str,
    partner_id: uuid.UUID | None,
    cash_trans_type_num: str | None,
) -> None:
    if not partner_id:
        return
    p = await session.get(Partner, partner_id)
    if not p:
        raise ValueError("Partner bulunamadı.")
    num = (cash_trans_type_num or "").strip()
    if voucher_type == "CASH_RECEIPT":
        if num in ("0003", "0006") and not p.is_supplier:
            raise ValueError("Bu kasa işlem türü için satıcı (tedarikçi) cari seçilmelidir.")
        if num in ("0004", "0005") and not p.is_customer:
            raise ValueError("Bu kasa işlem türü için müşteri cari seçilmelidir.")
    elif voucher_type == "BANK_PAYMENT":
        if num in ("0003", "0006") and not p.is_supplier:
            raise ValueError("Bu banka işlem türü için satıcı (tedarikçi) cari seçilmelidir.")
        if num in ("0004", "0005") and not p.is_customer:
            raise ValueError("Bu banka işlem türü için müşteri cari seçilmelidir.")


def _validate_money(tm: TotalMoneyIn) -> None:
    c = tm.currency_code.upper()
    if c == "TRY" and tm.fx_rate != Decimal("1"):
        raise ValueError("TRY için kur 1 olmalıdır.")
    if c != "TRY" and tm.fx_rate <= Decimal("0"):
        raise ValueError("Kur sıfırdan büyük olmalıdır.")


class VoucherEntryService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _get_branch(self, branch_id: uuid.UUID) -> Branch | None:
        return await self._session.get(Branch, branch_id)

    async def _assert_cash_bank_branch(
        self,
        branch_id: uuid.UUID,
        *,
        cash_journal_id: uuid.UUID | None,
        bank_account_id: uuid.UUID | None,
        counter_bank_account_id: uuid.UUID | None,
    ) -> None:
        if cash_journal_id:
            cj = await self._session.get(CashJournal, cash_journal_id)
            if not cj:
                raise ValueError("Kasa defteri bulunamadı.")
            if cj.branch_id != branch_id:
                raise ValueError("Kasa defteri seçilen şubeye ait değil.")
        if bank_account_id:
            ba = await self._session.get(BankAccount, bank_account_id)
            if not ba:
                raise ValueError("Banka hesabı bulunamadı.")
            if ba.branch_id != branch_id:
                raise ValueError("Banka hesabı seçilen şubeye ait değil.")
        if counter_bank_account_id:
            cb = await self._session.get(BankAccount, counter_bank_account_id)
            if not cb:
                raise ValueError("Karşı banka hesabı bulunamadı.")
            if cb.branch_id != branch_id:
                raise ValueError("Karşı banka hesabı seçilen şubeye ait değil.")

    async def allocate_document_number(self, fiscal_year: int, series_code: str) -> str:
        series_code = series_code.strip().upper()[:4]
        stmt = (
            select(DocumentNumberSequence)
            .where(
                DocumentNumberSequence.fiscal_year == fiscal_year,
                DocumentNumberSequence.series_code == series_code,
            )
            .with_for_update()
        )
        result = await self._session.execute(stmt)
        row = result.scalar_one_or_none()
        if row is None:
            row = DocumentNumberSequence(
                fiscal_year=fiscal_year,
                series_code=series_code,
                last_value=999_999_999,
            )
            self._session.add(row)
            await self._session.flush()

        row.last_value += 1
        if row.last_value > 9_999_999_999:
            raise ValueError("Belge numarası üst sınıra ulaştı.")
        await self._session.flush()
        return str(row.last_value).zfill(10)

    async def create_draft(
        self,
        body: VoucherEntryCreate,
        *,
        user_id: uuid.UUID | None,
    ) -> VoucherEntryHeader:
        br = await self._get_branch(body.branch_id)
        if not br or not br.is_active:
            raise ValueError("Şube bulunamadı veya pasif.")

        _validate_voucher_rules(
            body.voucher_type,
            partner_id=body.partner_id,
            cash_journal_id=body.cash_journal_id,
            bank_account_id=body.bank_account_id,
            counter_bank_account_id=body.counter_bank_account_id,
            expense_settlement_type=body.expense_settlement_type,
            virman_from_bank=body.virman_from_bank,
            cash_trans_type_num=body.cash_trans_type_num,
            user_bank_company_code=body.user_bank_company_code,
            user_bank_bankcode=body.user_bank_bankcode,
            user_bank_bank=body.user_bank_bank,
            user_bank_branch=body.user_bank_branch,
            user_bank_acc_num=body.user_bank_acc_num,
        )
        await _ensure_partner_roles_for_fis(
            self._session,
            voucher_type=body.voucher_type,
            partner_id=body.partner_id,
            cash_trans_type_num=body.cash_trans_type_num,
        )
        _validate_money(body.total_money)

        await self._assert_cash_bank_branch(
            body.branch_id,
            cash_journal_id=body.cash_journal_id,
            bank_account_id=body.bank_account_id,
            counter_bank_account_id=body.counter_bank_account_id,
        )

        hdr = VoucherEntryHeader(
            branch_id=body.branch_id,
            voucher_type=body.voucher_type,
            status="DRAFT",
            series_code=body.series_code.strip().upper()[:4],
            document_number_10=None,
            fiscal_year=body.fiscal_year,
            document_date=body.document_date,
            document_time=body.document_time,
            currency_code=body.total_money.currency_code.upper(),
            fx_rate=body.total_money.fx_rate,
            amount_local=body.total_money.amount_local,
            partner_id=body.partner_id,
            cash_journal_id=body.cash_journal_id,
            bank_account_id=body.bank_account_id,
            counter_bank_account_id=body.counter_bank_account_id,
            expense_settlement_type=body.expense_settlement_type,
            virman_from_bank=body.virman_from_bank,
            header_text=body.header_text,
            cash_trans_type_num=body.cash_trans_type_num,
            dc_indicator=body.dc_indicator,
            user_bank_company_code=body.user_bank_company_code,
            user_bank_bankcode=body.user_bank_bankcode,
            user_bank_bank=body.user_bank_bank,
            user_bank_branch=body.user_bank_branch,
            user_bank_acc_num=body.user_bank_acc_num,
            bank_counterparty_label=body.bank_counterparty_label,
            created_by=user_id,
        )
        self._session.add(hdr)
        await self._session.flush()

        for ln in body.lines:
            self._session.add(
                VoucherEntryLine(
                    header_id=hdr.id,
                    line_no=ln.line_no,
                    description=ln.description,
                    vat_rate=ln.vat_rate,
                    amount_local=ln.amount_local,
                    maturity_date=ln.maturity_date,
                ),
            )
        await self._session.flush()
        await self._session.refresh(hdr, attribute_names=["lines"])
        return hdr

    async def assign_document_number_if_needed(self, header_id: uuid.UUID) -> VoucherEntryHeader:
        hdr = await self._session.get(
            VoucherEntryHeader,
            header_id,
            options=(selectinload(VoucherEntryHeader.lines),),
        )
        if not hdr:
            raise ValueError("Fiş bulunamadı.")
        if hdr.status != "DRAFT":
            raise ValueError("Yalnızca taslak fişe numara atanır.")
        if hdr.document_number_10:
            return hdr
        num = await self.allocate_document_number(hdr.fiscal_year, hdr.series_code)
        hdr.document_number_10 = num
        await self._session.flush()
        await self._session.refresh(hdr, attribute_names=["lines"])
        return hdr

    async def update_draft(
        self,
        header_id: uuid.UUID,
        body: VoucherEntryUpdate,
    ) -> VoucherEntryHeader:
        hdr = await self._session.get(
            VoucherEntryHeader,
            header_id,
            options=(selectinload(VoucherEntryHeader.lines),),
        )
        if not hdr:
            raise ValueError("Fiş bulunamadı.")
        if hdr.status != "DRAFT":
            raise ValueError("Yalnızca taslak fiş güncellenebilir.")

        vt = body.voucher_type or hdr.voucher_type
        tm = body.total_money
        if tm:
            _validate_money(tm)

        partner_id = body.partner_id if body.partner_id is not None else hdr.partner_id
        cash_id = body.cash_journal_id if body.cash_journal_id is not None else hdr.cash_journal_id
        bank_id = body.bank_account_id if body.bank_account_id is not None else hdr.bank_account_id
        c_bank = body.counter_bank_account_id if body.counter_bank_account_id is not None else hdr.counter_bank_account_id
        exp = body.expense_settlement_type if body.expense_settlement_type is not None else hdr.expense_settlement_type
        vfb = body.virman_from_bank if body.virman_from_bank is not None else hdr.virman_from_bank
        ubc = body.user_bank_company_code if body.user_bank_company_code is not None else hdr.user_bank_company_code
        ubk = body.user_bank_bankcode if body.user_bank_bankcode is not None else hdr.user_bank_bankcode
        ubb = body.user_bank_bank if body.user_bank_bank is not None else hdr.user_bank_bank
        ubr = body.user_bank_branch if body.user_bank_branch is not None else hdr.user_bank_branch
        uba = body.user_bank_acc_num if body.user_bank_acc_num is not None else hdr.user_bank_acc_num
        ctn = body.cash_trans_type_num if body.cash_trans_type_num is not None else hdr.cash_trans_type_num

        _validate_voucher_rules(
            vt,
            partner_id=partner_id,
            cash_journal_id=cash_id,
            bank_account_id=bank_id,
            counter_bank_account_id=c_bank,
            expense_settlement_type=exp,
            virman_from_bank=vfb,
            cash_trans_type_num=ctn,
            user_bank_company_code=ubc,
            user_bank_bankcode=ubk,
            user_bank_bank=ubb,
            user_bank_branch=ubr,
            user_bank_acc_num=uba,
        )
        await _ensure_partner_roles_for_fis(
            self._session,
            voucher_type=vt,
            partner_id=partner_id,
            cash_trans_type_num=ctn,
        )

        eff_branch = body.branch_id if body.branch_id is not None else hdr.branch_id
        br2 = await self._get_branch(eff_branch)
        if not br2 or not br2.is_active:
            raise ValueError("Şube bulunamadı veya pasif.")
        await self._assert_cash_bank_branch(
            eff_branch,
            cash_journal_id=cash_id,
            bank_account_id=bank_id,
            counter_bank_account_id=c_bank,
        )

        if body.branch_id is not None:
            hdr.branch_id = body.branch_id
        if body.voucher_type is not None:
            hdr.voucher_type = body.voucher_type
        if body.series_code is not None:
            hdr.series_code = body.series_code.strip().upper()[:4]
        if body.fiscal_year is not None:
            hdr.fiscal_year = body.fiscal_year
        if body.document_date is not None:
            hdr.document_date = body.document_date
        if body.document_time is not None:
            hdr.document_time = body.document_time
        if body.total_money is not None:
            hdr.currency_code = body.total_money.currency_code.upper()
            hdr.fx_rate = body.total_money.fx_rate
            hdr.amount_local = body.total_money.amount_local
        if body.partner_id is not None:
            hdr.partner_id = body.partner_id
        if body.cash_journal_id is not None:
            hdr.cash_journal_id = body.cash_journal_id
        if body.bank_account_id is not None:
            hdr.bank_account_id = body.bank_account_id
        if body.counter_bank_account_id is not None:
            hdr.counter_bank_account_id = body.counter_bank_account_id
        if body.expense_settlement_type is not None:
            hdr.expense_settlement_type = body.expense_settlement_type
        if body.virman_from_bank is not None:
            hdr.virman_from_bank = body.virman_from_bank
        if body.header_text is not None:
            hdr.header_text = body.header_text
        if body.cash_trans_type_num is not None:
            hdr.cash_trans_type_num = body.cash_trans_type_num
        if body.dc_indicator is not None:
            hdr.dc_indicator = body.dc_indicator
        if body.user_bank_company_code is not None:
            hdr.user_bank_company_code = body.user_bank_company_code
        if body.user_bank_bankcode is not None:
            hdr.user_bank_bankcode = body.user_bank_bankcode
        if body.user_bank_bank is not None:
            hdr.user_bank_bank = body.user_bank_bank
        if body.user_bank_branch is not None:
            hdr.user_bank_branch = body.user_bank_branch
        if body.user_bank_acc_num is not None:
            hdr.user_bank_acc_num = body.user_bank_acc_num
        if body.bank_counterparty_label is not None:
            hdr.bank_counterparty_label = body.bank_counterparty_label

        if body.lines is not None:
            await self._session.execute(delete(VoucherEntryLine).where(VoucherEntryLine.header_id == hdr.id))
            for ln in body.lines:
                self._session.add(
                    VoucherEntryLine(
                        header_id=hdr.id,
                        line_no=ln.line_no,
                        description=ln.description,
                        vat_rate=ln.vat_rate,
                        amount_local=ln.amount_local,
                        maturity_date=ln.maturity_date,
                    ),
                )

        await self._session.flush()
        await self._session.refresh(hdr, attribute_names=["lines"])
        return hdr

    async def approve(self, header_id: uuid.UUID) -> VoucherEntryHeader:
        hdr = await self.assign_document_number_if_needed(header_id)
        if hdr.amount_local <= Decimal("0"):
            raise ValueError("Tutar sıfırdan büyük olmalıdır.")
        hdr.status = "APPROVED"
        await self._session.flush()
        await self._session.refresh(hdr, attribute_names=["lines"])
        return hdr

    async def cancel(self, header_id: uuid.UUID) -> VoucherEntryHeader:
        hdr = await self._session.get(
            VoucherEntryHeader,
            header_id,
            options=(selectinload(VoucherEntryHeader.lines),),
        )
        if not hdr:
            raise ValueError("Fiş bulunamadı.")
        if hdr.status == "CANCELLED":
            return hdr
        hdr.status = "CANCELLED"
        await self._session.flush()
        await self._session.refresh(hdr, attribute_names=["lines"])
        return hdr

    async def get(self, header_id: uuid.UUID) -> VoucherEntryHeader | None:
        result = await self._session.execute(
            select(VoucherEntryHeader)
            .where(VoucherEntryHeader.id == header_id)
            .options(selectinload(VoucherEntryHeader.lines)),
        )
        return result.scalar_one_or_none()

    async def list_entries(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        status: str | None = None,
        partner_id: uuid.UUID | None = None,
        only_with_partner: bool = False,
    ) -> list[VoucherEntryHeader]:
        q = select(VoucherEntryHeader).options(selectinload(VoucherEntryHeader.lines))
        if status:
            q = q.where(VoucherEntryHeader.status == status)
        if partner_id is not None:
            q = q.where(VoucherEntryHeader.partner_id == partner_id)
        if only_with_partner:
            q = q.where(VoucherEntryHeader.partner_id.isnot(None))
        q = q.order_by(VoucherEntryHeader.document_date.desc(), VoucherEntryHeader.created_at.desc())
        q = q.offset(skip).limit(limit)
        result = await self._session.execute(q)
        return list(result.scalars().unique().all())

    async def partner_voucher_balance_rows(
        self,
        *,
        partner_id: uuid.UUID | None = None,
    ) -> list[dict[str, object]]:
        """Onaylı fişlerden cari bazında borç / alacak / bakiye (yerel para).

        - Saf cari fişi: PARTNER_DEBIT → borç, PARTNER_CREDIT → alacak.
        - Kasa/banka/gider fişinde cari seçiliyse: dc_indicator B → borç, A → alacak.
        """
        borc_expr = case(
            (VoucherEntryHeader.voucher_type == "PARTNER_DEBIT", VoucherEntryHeader.amount_local),
            (
                and_(
                    VoucherEntryHeader.voucher_type.notin_(["PARTNER_DEBIT", "PARTNER_CREDIT"]),
                    VoucherEntryHeader.partner_id.isnot(None),
                    VoucherEntryHeader.dc_indicator == "B",
                ),
                VoucherEntryHeader.amount_local,
            ),
            else_=0,
        )
        alacak_expr = case(
            (VoucherEntryHeader.voucher_type == "PARTNER_CREDIT", VoucherEntryHeader.amount_local),
            (
                and_(
                    VoucherEntryHeader.voucher_type.notin_(["PARTNER_DEBIT", "PARTNER_CREDIT"]),
                    VoucherEntryHeader.partner_id.isnot(None),
                    VoucherEntryHeader.dc_indicator == "A",
                ),
                VoucherEntryHeader.amount_local,
            ),
            else_=0,
        )
        base_where = [
            VoucherEntryHeader.status == "APPROVED",
            VoucherEntryHeader.partner_id.isnot(None),
        ]
        if partner_id is not None:
            base_where.append(VoucherEntryHeader.partner_id == partner_id)

        stmt = (
            select(
                VoucherEntryHeader.partner_id,
                func.coalesce(func.sum(borc_expr), 0),
                func.coalesce(func.sum(alacak_expr), 0),
            )
            .where(*base_where)
            .group_by(VoucherEntryHeader.partner_id)
        )

        result = await self._session.execute(stmt)
        rows_out: list[dict[str, object]] = []
        for pid, borc, alacak in result.all():
            b = borc if isinstance(borc, Decimal) else Decimal(str(borc))
            a = alacak if isinstance(alacak, Decimal) else Decimal(str(alacak))
            net = b - a
            rows_out.append(
                {
                    "partner_id": pid,
                    "borc_total": b,
                    "alacak_total": a,
                    "bakiye": net,
                },
            )
        return rows_out

    async def cash_journal_voucher_balance_rows(self) -> list[dict[str, object]]:
        """Onaylı fişlerden kasa defteri bazında borç / alacak / bakiye (yerel para).

        dc_indicator B → kasa borç hareketi, A → alacak. VIRMAN fişinde dc boşsa
        virman_from_bank=False iken kasa girişi (borç), True iken çıkış (alacak) varsayılır.
        """
        amt = VoucherEntryHeader.amount_local
        vt = VoucherEntryHeader.voucher_type
        cj = VoucherEntryHeader.cash_journal_id
        dc = VoucherEntryHeader.dc_indicator
        st = VoucherEntryHeader.status
        vfb = VoucherEntryHeader.virman_from_bank

        borc_expr = case(
            (and_(cj.isnot(None), dc == "B"), amt),
            (
                and_(
                    cj.isnot(None),
                    dc.is_(None),
                    vt == "VIRMAN_CASH_BANK",
                    vfb.is_(False),
                ),
                amt,
            ),
            else_=0,
        )
        alacak_expr = case(
            (and_(cj.isnot(None), dc == "A"), amt),
            (
                and_(
                    cj.isnot(None),
                    dc.is_(None),
                    vt == "VIRMAN_CASH_BANK",
                    vfb.is_(True),
                ),
                amt,
            ),
            else_=0,
        )

        stmt = (
            select(
                cj,
                func.coalesce(func.sum(borc_expr), 0),
                func.coalesce(func.sum(alacak_expr), 0),
            )
            .where(st == "APPROVED", cj.isnot(None))
            .group_by(cj)
        )

        result = await self._session.execute(stmt)
        rows_out: list[dict[str, object]] = []
        for cid, borc, alacak in result.all():
            b = borc if isinstance(borc, Decimal) else Decimal(str(borc))
            a = alacak if isinstance(alacak, Decimal) else Decimal(str(alacak))
            net = b - a
            rows_out.append(
                {
                    "cash_journal_id": cid,
                    "borc_total": b,
                    "alacak_total": a,
                    "bakiye": net,
                },
            )
        return rows_out

    async def bank_account_voucher_balance_rows(self) -> list[dict[str, object]]:
        """Onaylı fişlerden banka hesabı (GL banka satırı) bazında borç / alacak / bakiye.

        dc_indicator B → borç, A → alacak. VIRMAN'da dc boşsa: bankaya giriş borç, çıkış alacak.
        """
        amt = VoucherEntryHeader.amount_local
        vt = VoucherEntryHeader.voucher_type
        ba = VoucherEntryHeader.bank_account_id
        dc = VoucherEntryHeader.dc_indicator
        st = VoucherEntryHeader.status
        vfb = VoucherEntryHeader.virman_from_bank

        borc_expr = case(
            (and_(ba.isnot(None), dc == "B"), amt),
            (
                and_(
                    ba.isnot(None),
                    dc.is_(None),
                    vt == "VIRMAN_CASH_BANK",
                    vfb.is_(True),
                ),
                amt,
            ),
            else_=0,
        )
        alacak_expr = case(
            (and_(ba.isnot(None), dc == "A"), amt),
            (
                and_(
                    ba.isnot(None),
                    dc.is_(None),
                    vt == "VIRMAN_CASH_BANK",
                    vfb.is_(False),
                ),
                amt,
            ),
            else_=0,
        )

        stmt = (
            select(
                ba,
                func.coalesce(func.sum(borc_expr), 0),
                func.coalesce(func.sum(alacak_expr), 0),
            )
            .where(st == "APPROVED", ba.isnot(None))
            .group_by(ba)
        )

        result = await self._session.execute(stmt)
        rows_out: list[dict[str, object]] = []
        for bid, borc, alacak in result.all():
            b = borc if isinstance(borc, Decimal) else Decimal(str(borc))
            a = alacak if isinstance(alacak, Decimal) else Decimal(str(alacak))
            net = b - a
            rows_out.append(
                {
                    "bank_account_id": bid,
                    "borc_total": b,
                    "alacak_total": a,
                    "bakiye": net,
                },
            )
        return rows_out
