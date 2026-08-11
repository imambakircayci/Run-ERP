"""KOBİ fiş girişi servisi."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import and_, case, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.partner import Partner
from app.models.finance.bank_account import BankAccount
from app.models.finance.branch import Branch
from app.models.finance.cash_journal import CashJournal
from app.models.finance.document_number_sequence import DocumentNumberSequence
from app.models.finance.gl_account import GlAccount
from app.models.finance.user_bank_code import UserBankCode
from app.models.finance.voucher_entry import VoucherEntryHeader, VoucherEntryLine
from app.schemas.voucher_entry import (
    TotalMoneyIn,
    VoucherEntryCreate,
    VoucherEntryHeaderPatch,
    VoucherEntryUpdate,
    VoucherLineIn,
)

# Fiş belge numarası tek sayaçla artar (mali yıl başına). Başlıktaki `series_code` (CB/KB/…)
# görüntü ve iş kuralı içindir; numara seriye göre sıfırlanmaz.
_GLOBAL_VOUCHER_DOC_SERIES = "0000"


def _voucher_header_amount_try_expr():
    """Başlıktaki `amount_local` = belge para biriminde; cari/kasa toplamları için TRY: tutar × kur."""
    return case(
        (func.upper(VoucherEntryHeader.currency_code) == "TRY", VoucherEntryHeader.amount_local),
        else_=(VoucherEntryHeader.amount_local * VoucherEntryHeader.fx_rate),
    )


# Satınalma faturası / iade: kalem `amount_local` zaten KDV+ÖTV dahil brüttür; satır `vat_rate` alanı
# cari hesabında kullanılmamalı (aksi halde net×(1+KDV) formülü brüt üzerine tekrar KDV uygular).
_PI_HEADER_MOVEMENT_TYPES = (
    "SUPPLIER_PURCHASE_INVOICE",
    "SUPPLIER_PURCHASE_RETURN_INVOICE",
)
_LEGACY_PI_AUTO_CREDIT_MARKER = "AUTO_SUPPLIER_PURCHASE_INVOICE:%"
_LEGACY_SALES_AUTO_DEBIT_MARKER = "AUTO_SALES_INVOICE:%"
_LEGACY_SALES_AUTO_CREDIT_MARKER = "AUTO_SALES_CREDIT_NOTE:%"


def _partner_movement_try_for_balance(cari_line_sums, amt_hdr_try):
    """Cari bakiye / hareket satırlarında fiş başına TRY tutarı (kasa-fiş satırı toplamı mantığı)."""
    return case(
        (
            or_(
                VoucherEntryHeader.voucher_type.in_(list(_PI_HEADER_MOVEMENT_TYPES)),
                and_(
                    VoucherEntryHeader.voucher_type == "PARTNER_CREDIT",
                    VoucherEntryHeader.header_text.like(_LEGACY_PI_AUTO_CREDIT_MARKER),
                ),
            ),
            amt_hdr_try,
        ),
        (
            VoucherEntryHeader.voucher_type.in_(list(_PARTNER_FAMILY_TYPES)),
            func.coalesce(cari_line_sums.c.lines_try_sum, amt_hdr_try),
        ),
        else_=amt_hdr_try,
    )


# Saf cari fişi aileleri — borç/alacak/virman hesaplarında ortak: PARTNER_DEBIT,
# PARTNER_CREDIT, PARTNER_VIRMAN, SUPPLIER_PURCHASE_INVOICE (PI; alacak yönü),
# SUPPLIER_PURCHASE_RETURN_INVOICE (PI iade; borç yönü),
# CUSTOMER_SALES_INVOICE (SF; borç) ve CUSTOMER_SALES_RETURN_INVOICE (SI; alacak).
_PARTNER_FAMILY_TYPES = (
    "PARTNER_DEBIT",
    "PARTNER_CREDIT",
    "PARTNER_VIRMAN",
    "SUPPLIER_PURCHASE_INVOICE",
    "SUPPLIER_PURCHASE_RETURN_INVOICE",
    "CUSTOMER_SALES_INVOICE",
    "CUSTOMER_SALES_RETURN_INVOICE",
)
# Cari alacak yönünde davranan voucher türleri (bakiye akışı PARTNER_CREDIT ile özdeş).
_CREDIT_SIDE_TYPES = (
    "PARTNER_CREDIT",
    "SUPPLIER_PURCHASE_INVOICE",
    "CUSTOMER_SALES_RETURN_INVOICE",
)
# Cari borç yönünde davranan voucher türleri (bakiye akışı PARTNER_DEBIT ile özdeş).
_DEBIT_SIDE_TYPES = (
    "PARTNER_DEBIT",
    "SUPPLIER_PURCHASE_RETURN_INVOICE",
    "CUSTOMER_SALES_INVOICE",
)


def _partner_cari_fis_gross_line_sum_try_subquery():
    """CB/CA/PI fişlerinde cari hareketi: tüm satırların brüt (net+KDV) toplamı, TRY. Fiş formu ile uyumlu."""
    h = VoucherEntryHeader
    l = VoucherEntryLine
    gross_doc = l.amount_local * (1 + func.coalesce(l.vat_rate, 0) / 100)
    line_try = case(
        (func.upper(h.currency_code) == "TRY", gross_doc),
        else_=(gross_doc * h.fx_rate),
    )
    return (
        select(
            l.header_id,
            func.coalesce(func.sum(line_try), 0).label("lines_try_sum"),
        )
        .select_from(l)
        .join(h, l.header_id == h.id)
        .where(h.voucher_type.in_(list(_PARTNER_FAMILY_TYPES)))
        .group_by(l.header_id)
    ).subquery()


def _validate_voucher_rules(
    voucher_type: str,
    *,
    partner_id: uuid.UUID | None,
    counterparty_partner_id: uuid.UUID | None = None,
    cash_journal_id: uuid.UUID | None,
    bank_account_id: uuid.UUID | None,
    counter_bank_account_id: uuid.UUID | None,
    expense_settlement_type: str | None,
    virman_from_bank: bool | None,
    dc_indicator: str | None = None,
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

    if voucher_type in (
        "PARTNER_DEBIT",
        "PARTNER_CREDIT",
        "SUPPLIER_PURCHASE_INVOICE",
        "SUPPLIER_PURCHASE_RETURN_INVOICE",
        "CUSTOMER_SALES_INVOICE",
        "CUSTOMER_SALES_RETURN_INVOICE",
    ):
        if not partner_id:
            raise ValueError("Cari fişi için partner seçimi zorunludur.")
    elif voucher_type == "PARTNER_VIRMAN":
        if not partner_id or not counterparty_partner_id:
            raise ValueError("Cari virman fişi için borç cari ve alacak cari seçimi zorunludur.")
        if partner_id == counterparty_partner_id:
            raise ValueError("Borç cari ve alacak cari farklı olmalıdır.")
    elif voucher_type == "CASH_RECEIPT":
        # Tahsilat/ödeme fişinin para kenarı ya kasa defteri ya banka hesabıdır; defter
        # üyeliği voucher_type'a değil bu iki alana bakar (bkz. cash_journal_ /
        # bank_account_voucher_balance_rows). POS tahsilatları da banka kenarlı
        # CASH_RECEIPT üretir, banka fiş girişi de aynı tipi kullanır.
        if not cash_journal_id and not bank_account_id and not _user_bank_ok():
            raise ValueError(
                "Tahsilat/ödeme fişi için kasa defteri veya banka hesabı zorunludur.",
            )
        # Yön göstergesi zorunlu: kasa bakiyesi de cari bakiyesi de dc_indicator'a bağlı;
        # null bırakılırsa tutar her iki defterde de 0 katkı verir (para kaydı görünmez olur).
        if dc_indicator not in ("B", "A"):
            raise ValueError("Kasa fişi için borç/alacak yön göstergesi (B/A) zorunludur.")
        num = (cash_trans_type_num or "").strip()
        # Cari (partner) yalnızca cari-bağlı kasa türlerinde zorunludur:
        # 0003 satıcıya ödeme, 0004 müşteri tahsilat, 0005 müşteri avans, 0006 satıcı avans,
        # 0013 müşteri mahsup, 0014 satıcı iade alımı, 0021 satıcı mahsup.
        # Diğer türler (0001/0002 genel hareket, 0008 perakende satış tahsilatı,
        # 0009-0012 hizmet/kira/diğer gelir, 0015-0020 gider vb.) cari gerektirmez.
        if num in ("0003", "0004", "0005", "0006", "0013", "0014", "0021"):
            if not partner_id:
                raise ValueError("Bu kasa işlem türü için cari (partner) seçimi zorunludur.")
    elif voucher_type == "BANK_PAYMENT":
        num = (cash_trans_type_num or "").strip()
        has_bank = bool(bank_account_id) or _user_bank_ok()
        # Yön göstergesi zorunlu (0007 bankalar-arası hariç): banka ve cari bakiyesi dc'ye
        # bağlı; null → tutar defterde görünmez.
        if num != "0007" and dc_indicator not in ("B", "A"):
            raise ValueError("Banka fişi için borç/alacak yön göstergesi (B/A) zorunludur.")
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
    if (getattr(p, "status", "ACTIVE") or "ACTIVE").strip().upper() != "ACTIVE":
        raise ValueError("Cari pasif (aktif değil); finans fişine eklenemez.")
    if voucher_type == "SUPPLIER_PURCHASE_INVOICE" and not p.is_supplier:
        raise ValueError("Satınalma faturası alacak fişi için cari kartında tedarikçi rolü olmalıdır.")
    if voucher_type == "SUPPLIER_PURCHASE_RETURN_INVOICE" and not p.is_supplier:
        raise ValueError(
            "Satınalma iade faturası borç fişi için cari kartında tedarikçi rolü olmalıdır.",
        )
    if voucher_type == "CUSTOMER_SALES_INVOICE" and not p.is_customer:
        raise ValueError("Satış faturası fişi için cari kartında müşteri rolü olmalıdır.")
    if voucher_type == "CUSTOMER_SALES_RETURN_INVOICE" and not p.is_customer:
        raise ValueError("Satış iade faturası fişi için cari kartında müşteri rolü olmalıdır.")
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


def _normalize_currency_code(raw: str) -> str:
    s = raw.strip().upper()
    if len(s) != 3 or not s.isascii() or not s.isalpha():
        raise ValueError("Para birimi 3 harfli ISO kodu olmalıdır (ör. TRY, USD, EUR).")
    return s


def _validate_money(tm: TotalMoneyIn) -> None:
    c = _normalize_currency_code(tm.currency_code)
    if c == "TRY" and tm.fx_rate != Decimal("1"):
        raise ValueError("TRY için kur 1 olmalıdır.")
    if c != "TRY" and tm.fx_rate <= Decimal("0"):
        raise ValueError("Kur sıfırdan büyük olmalıdır.")


def _kasa_partner_split_num(num: str | None) -> bool:
    return (num or "").strip() in ("0003", "0004", "0005", "0006")


def _bank_partner_split_num(num: str | None) -> bool:
    return (num or "").strip() in ("0003", "0004", "0005", "0006")


def _synthetic_voucher_lines(
    *,
    voucher_type: str,
    partner_id: uuid.UUID | None,
    counterparty_partner_id: uuid.UUID | None = None,
    cash_trans_type_num: str | None,
    cash_journal_id: uuid.UUID | None = None,
    bank_account_id: uuid.UUID | None = None,
    counter_bank_account_id: uuid.UUID | None,
    expense_settlement_type: str | None,
    amount_local: Decimal,
) -> list[VoucherLineIn]:
    """İstemci kalem göndermediğinde BKPF tek kayıt + BSEG’de anlamlı satır sayısı (SAP benzeri).

    - Tek taraflı / tek hesap vurgusu: 1 BSEG satırı (ör. yalnız kasa girişi).
    - Cari + kasa/banka birlikte: 2 BSEG satırı (ör. bankadan müşteri tahsilat).
    Belge türü yalnız başlıkta (BKPF); kalemlerde yok.
    """
    ctn = (cash_trans_type_num or "").strip()
    amt = amount_local

    def one(desc: str) -> list[VoucherLineIn]:
        return [VoucherLineIn(line_no=1, description=desc, vat_rate=None, amount_local=amt, maturity_date=None)]

    def two(d1: str, d2: str) -> list[VoucherLineIn]:
        return [
            VoucherLineIn(line_no=1, description=d1, vat_rate=None, amount_local=amt, maturity_date=None),
            VoucherLineIn(line_no=2, description=d2, vat_rate=None, amount_local=amt, maturity_date=None),
        ]

    if voucher_type in ("PARTNER_DEBIT", "PARTNER_CREDIT"):
        return one("Cari hareketi")

    if voucher_type == "SUPPLIER_PURCHASE_INVOICE":
        return one("Satınalma faturası alacak")

    if voucher_type == "SUPPLIER_PURCHASE_RETURN_INVOICE":
        return one("Satınalma iade faturası borç")

    if voucher_type == "CUSTOMER_SALES_INVOICE":
        return one("Satış faturası")

    if voucher_type == "CUSTOMER_SALES_RETURN_INVOICE":
        return one("Satış iade faturası")

    if voucher_type == "PARTNER_VIRMAN":
        return two("Borç cari", "Alacak cari")

    if voucher_type == "CASH_RECEIPT":
        # Para kenarı banka hesabı da olabilir (POS tahsilatı, banka fiş girişi).
        side = "Banka" if (bank_account_id and not cash_journal_id) else "Kasa"
        if partner_id and _kasa_partner_split_num(ctn):
            return two(f"{side} tarafı", "Cari tarafı")
        return one(f"{side} hareketi")

    if voucher_type == "BANK_PAYMENT":
        if ctn == "0007" and counter_bank_account_id:
            return two("Kaynak banka tarafı", "Karşı banka tarafı")
        if partner_id and _bank_partner_split_num(ctn):
            return two("Banka tarafı", "Cari tarafı")
        return one("Banka hareketi")

    if voucher_type == "EXPENSE":
        if expense_settlement_type == "PARTNER" and partner_id:
            return two("Gider tarafı", "Cari tarafı")
        return one("Gider hareketi")

    if voucher_type == "VIRMAN_CASH_BANK":
        return two("Kasa tarafı", "Banka tarafı")

    return one("Fiş kalemi")


class VoucherEntryService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _reload_header_with_lines(self, header_id: uuid.UUID) -> VoucherEntryHeader:
        """flush sonrası tüm skaler alanlar + satırları tek sorguda yükle (async ORM + Pydantic)."""
        result = await self._session.execute(
            select(VoucherEntryHeader)
            .where(VoucherEntryHeader.id == header_id)
            .options(selectinload(VoucherEntryHeader.lines)),
        )
        row = result.scalar_one_or_none()
        if not row:
            raise ValueError("Fiş bulunamadı.")
        return row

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

    async def _validate_cash_journal_currency(
        self,
        cur: str,
        cash_journal_id: uuid.UUID | None,
    ) -> None:
        if cash_journal_id is None:
            return
        cj = await self._session.get(CashJournal, cash_journal_id)
        if not cj or not cj.is_active:
            raise ValueError("Kasa defteri bulunamadı veya pasif.")
        jc = _normalize_currency_code(cj.currency_code)
        if jc != cur:
            raise ValueError(
                f"Para birimi ({cur}), seçilen kasa defterinin para birimi ({jc}) ile aynı olmalıdır.",
            )

    async def _validate_bank_gl_currency(
        self,
        cur: str,
        bank_account_id: uuid.UUID | None,
        label: str,
    ) -> None:
        if bank_account_id is None:
            return
        ba = await self._session.get(BankAccount, bank_account_id)
        if not ba or not ba.is_active:
            raise ValueError(f"{label} bulunamadı veya pasif.")
        # gl_account_id opsiyoneldir (BankAccount.gl_account_id nullable). Hesap planı bağı
        # yoksa uygulanacak para birimi kısıtı da yoktur; fişi reddetmek yerine kontrol atlanır.
        if ba.gl_account_id is None:
            return
        gl = await self._session.get(GlAccount, ba.gl_account_id)
        if not gl or not gl.is_active:
            raise ValueError(f"{label} için hesap planı kaydı bulunamadı veya pasif.")
        rest = (gl.currency_restriction or "").strip().upper()
        if rest and rest != cur:
            raise ValueError(
                f"Para birimi ({cur}), {label} için hesap planı para birimi kısıtı ({rest}) ile aynı olmalıdır.",
            )

    async def _validate_user_bank_currency_matches(
        self,
        cur: str,
        company_code: str | None,
        bankcode: str | None,
        bank: str | None,
        branch: str | None,
        bank_acc_num: str | None,
    ) -> None:
        if not all(
            x is not None and str(x).strip()
            for x in (company_code, bankcode, bank, branch, bank_acc_num)
        ):
            return
        cc = str(company_code).strip().upper()[:4]
        bc = str(bankcode).strip()[:5]
        bk = str(bank).strip().upper()[:4]
        br = str(branch).strip()[:5]
        acc = str(bank_acc_num).strip()[:34]
        stmt = select(UserBankCode).where(
            UserBankCode.company_code == cc,
            UserBankCode.bankcode == bc,
            UserBankCode.bank == bk,
            UserBankCode.branch == br,
            UserBankCode.bank_acc_num == acc,
        )
        result = await self._session.execute(stmt)
        ub = result.scalar_one_or_none()
        if not ub:
            raise ValueError(
                "Banka uyarlaması bulunamadı; şirket / banka / şube / hesap bilgilerini kontrol edin.",
            )
        uc = _normalize_currency_code(ub.currency)
        if uc != cur:
            raise ValueError(
                f"Para birimi ({cur}), banka uyarlamasındaki para birimi ({uc}) ile aynı olmalıdır.",
            )

    async def _validate_currency_against_sources(
        self,
        *,
        currency_code: str,
        cash_journal_id: uuid.UUID | None,
        bank_account_id: uuid.UUID | None,
        counter_bank_account_id: uuid.UUID | None,
        user_bank_company_code: str | None,
        user_bank_bankcode: str | None,
        user_bank_bank: str | None,
        user_bank_branch: str | None,
        user_bank_acc_num: str | None,
    ) -> None:
        cur = _normalize_currency_code(currency_code)
        await self._validate_cash_journal_currency(cur, cash_journal_id)
        await self._validate_bank_gl_currency(cur, bank_account_id, "Banka hesabı")
        await self._validate_bank_gl_currency(cur, counter_bank_account_id, "Karşı banka hesabı")
        await self._validate_user_bank_currency_matches(
            cur,
            user_bank_company_code,
            user_bank_bankcode,
            user_bank_bank,
            user_bank_branch,
            user_bank_acc_num,
        )

    async def _max_document_number_for_fiscal_year(self, fiscal_year: int) -> int | None:
        """Mevcut fiş başlıklarındaki en büyük 10 haneli belge no (global sayaca geçiş için)."""
        result = await self._session.execute(
            select(func.max(VoucherEntryHeader.document_number_10)).where(
                VoucherEntryHeader.fiscal_year == fiscal_year,
                VoucherEntryHeader.document_number_10.isnot(None),
            ),
        )
        raw = result.scalar_one_or_none()
        if raw is None:
            return None
        s = str(raw).strip()
        if not s.isdigit() or len(s) > 10:
            return None
        return int(s)

    async def allocate_document_number(self, fiscal_year: int, series_code: str) -> str:
        """10 haneli belge numarası: mali yıl başına tek sayaç (tüm seri/türler ortak).

        ``series_code`` üst bilgi olarak kalır (CB/KB/MT/…); borç–alacak veya fiş tipi
        değişince numara sıfırlanmaz, her kesin kayıtta +1.
        """
        _ = series_code
        stmt = (
            select(DocumentNumberSequence)
            .where(
                DocumentNumberSequence.fiscal_year == fiscal_year,
                DocumentNumberSequence.series_code == _GLOBAL_VOUCHER_DOC_SERIES,
            )
            .with_for_update()
        )
        result = await self._session.execute(stmt)
        row = result.scalar_one_or_none()
        if row is None:
            row = DocumentNumberSequence(
                fiscal_year=fiscal_year,
                series_code=_GLOBAL_VOUCHER_DOC_SERIES,
                last_value=999_999_999,
            )
            self._session.add(row)
            await self._session.flush()
            mx = await self._max_document_number_for_fiscal_year(fiscal_year)
            if mx is not None and mx > row.last_value:
                row.last_value = mx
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
            counterparty_partner_id=body.counterparty_partner_id,
            cash_journal_id=body.cash_journal_id,
            bank_account_id=body.bank_account_id,
            counter_bank_account_id=body.counter_bank_account_id,
            expense_settlement_type=body.expense_settlement_type,
            virman_from_bank=body.virman_from_bank,
            dc_indicator=body.dc_indicator,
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
        if body.voucher_type == "PARTNER_VIRMAN" and body.counterparty_partner_id:
            cp = await self._session.get(Partner, body.counterparty_partner_id)
            if not cp:
                raise ValueError("Alacak cari bulunamadı.")
            if (getattr(cp, "status", "ACTIVE") or "ACTIVE").strip().upper() != "ACTIVE":
                raise ValueError("Alacak cari pasif (aktif değil); finans fişine eklenemez.")
        _validate_money(body.total_money)
        await self._validate_currency_against_sources(
            currency_code=body.total_money.currency_code,
            cash_journal_id=body.cash_journal_id,
            bank_account_id=body.bank_account_id,
            counter_bank_account_id=body.counter_bank_account_id,
            user_bank_company_code=body.user_bank_company_code,
            user_bank_bankcode=body.user_bank_bankcode,
            user_bank_bank=body.user_bank_bank,
            user_bank_branch=body.user_bank_branch,
            user_bank_acc_num=body.user_bank_acc_num,
        )

        await self._assert_cash_bank_branch(
            body.branch_id,
            cash_journal_id=body.cash_journal_id,
            bank_account_id=body.bank_account_id,
            counter_bank_account_id=body.counter_bank_account_id,
        )

        is_pi = body.voucher_type in (
            "SUPPLIER_PURCHASE_INVOICE",
            "SUPPLIER_PURCHASE_RETURN_INVOICE",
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
            counterparty_partner_id=body.counterparty_partner_id,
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
            # SUPPLIER_PURCHASE_INVOICE alanları yalnız PI türünde anlamlı; diğer türlerde
            # gönderilmiş değerler dahi NULL'lanır ki ayraç kirlenmesin.
            supplier_invoice_no=body.supplier_invoice_no if is_pi else None,
            supplier_invoice_date=body.supplier_invoice_date if is_pi else None,
            supplier_invoice_doc_kind=body.supplier_invoice_doc_kind if is_pi else None,
            payment_term_days=body.payment_term_days if is_pi else None,
            due_date=body.due_date if is_pi else None,
            taxable_amount=body.taxable_amount if is_pi else None,
            vat_rate=body.vat_rate if is_pi else None,
            otv_rate=body.otv_rate if is_pi else None,
            gross_amount=body.gross_amount if is_pi else None,
            linked_purchase_receipt_id=body.linked_purchase_receipt_id if is_pi else None,
            created_by=user_id,
        )
        self._session.add(hdr)
        await self._session.flush()

        lines_to_persist = (
            body.lines
            if body.lines
            else _synthetic_voucher_lines(
                voucher_type=body.voucher_type,
                partner_id=body.partner_id,
                counterparty_partner_id=body.counterparty_partner_id,
                cash_trans_type_num=body.cash_trans_type_num,
                cash_journal_id=body.cash_journal_id,
                bank_account_id=body.bank_account_id,
                counter_bank_account_id=body.counter_bank_account_id,
                expense_settlement_type=body.expense_settlement_type,
                amount_local=body.total_money.amount_local,
            )
        )
        for ln in lines_to_persist:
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
        return await self._reload_header_with_lines(hdr.id)

    async def create_posted(
        self,
        body: VoucherEntryCreate,
        *,
        user_id: uuid.UUID | None,
    ) -> VoucherEntryHeader:
        """Taslak oluştur + belge numarası ve kesin kayıt (ayrı onay HTTP uçu yok)."""
        hdr = await self.create_draft(body, user_id=user_id)
        return await self._commit_posted(hdr.id)

    async def update_draft_and_post(
        self,
        header_id: uuid.UUID,
        body: VoucherEntryUpdate,
    ) -> VoucherEntryHeader:
        """Taslak güncelle + aynı işlemde kesinleştir (yalnızca DRAFT fişler)."""
        await self.update_draft(header_id, body)
        return await self._commit_posted(header_id)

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
        return await self._reload_header_with_lines(hdr.id)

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
        cp_id = body.counterparty_partner_id if body.counterparty_partner_id is not None else hdr.counterparty_partner_id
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
            counterparty_partner_id=cp_id,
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
        if vt == "PARTNER_VIRMAN" and cp_id:
            cp_row = await self._session.get(Partner, cp_id)
            if not cp_row:
                raise ValueError("Alacak cari bulunamadı.")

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

        eff_currency = body.total_money.currency_code if body.total_money else hdr.currency_code
        await self._validate_currency_against_sources(
            currency_code=eff_currency,
            cash_journal_id=cash_id,
            bank_account_id=bank_id,
            counter_bank_account_id=c_bank,
            user_bank_company_code=ubc,
            user_bank_bankcode=ubk,
            user_bank_bank=ubb,
            user_bank_branch=ubr,
            user_bank_acc_num=uba,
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
        if body.voucher_type is not None and body.voucher_type != "PARTNER_VIRMAN":
            hdr.counterparty_partner_id = None
        elif hdr.voucher_type == "PARTNER_VIRMAN" and body.counterparty_partner_id is not None:
            hdr.counterparty_partner_id = body.counterparty_partner_id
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

        # SUPPLIER_PURCHASE_INVOICE / SUPPLIER_PURCHASE_RETURN_INVOICE (PI / PI iade) alanları —
        # yalnız bu türlerde geçerlidir. Tür değişip PI'dan çıkıldıysa eski PI alanları temizlenir.
        eff_voucher_type = body.voucher_type or hdr.voucher_type
        if eff_voucher_type in (
            "SUPPLIER_PURCHASE_INVOICE",
            "SUPPLIER_PURCHASE_RETURN_INVOICE",
        ):
            if body.supplier_invoice_no is not None:
                hdr.supplier_invoice_no = body.supplier_invoice_no
            if body.supplier_invoice_date is not None:
                hdr.supplier_invoice_date = body.supplier_invoice_date
            if body.supplier_invoice_doc_kind is not None:
                hdr.supplier_invoice_doc_kind = body.supplier_invoice_doc_kind
            if body.payment_term_days is not None:
                hdr.payment_term_days = body.payment_term_days
            if body.due_date is not None:
                hdr.due_date = body.due_date
            if body.taxable_amount is not None:
                hdr.taxable_amount = body.taxable_amount
            if body.vat_rate is not None:
                hdr.vat_rate = body.vat_rate
            if body.otv_rate is not None:
                hdr.otv_rate = body.otv_rate
            if body.gross_amount is not None:
                hdr.gross_amount = body.gross_amount
            if body.linked_purchase_receipt_id is not None:
                hdr.linked_purchase_receipt_id = body.linked_purchase_receipt_id
        else:
            hdr.supplier_invoice_no = None
            hdr.supplier_invoice_date = None
            hdr.supplier_invoice_doc_kind = None
            hdr.payment_term_days = None
            hdr.due_date = None
            hdr.taxable_amount = None
            hdr.vat_rate = None
            hdr.otv_rate = None
            hdr.gross_amount = None
            hdr.linked_purchase_receipt_id = None

        if body.lines is not None:
            await self._session.execute(delete(VoucherEntryLine).where(VoucherEntryLine.header_id == hdr.id))
            lines_to_persist = (
                body.lines
                if body.lines
                else _synthetic_voucher_lines(
                    voucher_type=hdr.voucher_type,
                    partner_id=hdr.partner_id,
                    counterparty_partner_id=hdr.counterparty_partner_id,
                    cash_trans_type_num=hdr.cash_trans_type_num,
                    cash_journal_id=hdr.cash_journal_id,
                    bank_account_id=hdr.bank_account_id,
                    counter_bank_account_id=hdr.counter_bank_account_id,
                    expense_settlement_type=hdr.expense_settlement_type,
                    amount_local=hdr.amount_local,
                )
            )
            for ln in lines_to_persist:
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
        return await self._reload_header_with_lines(hdr.id)

    async def _commit_posted(self, header_id: uuid.UUID) -> VoucherEntryHeader:
        """Belge numarası üretir, durumu APPROVED yapar (iç kullanım)."""
        hdr = await self.assign_document_number_if_needed(header_id)
        if hdr.amount_local <= Decimal("0"):
            raise ValueError("Tutar sıfırdan büyük olmalıdır.")
        hdr.status = "APPROVED"
        await self._session.flush()
        return await self._reload_header_with_lines(hdr.id)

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
        return await self._reload_header_with_lines(hdr.id)

    async def delete_voucher(self, header_id: uuid.UUID) -> None:
        """Taslak veya iptal edilmiş fişi veritabanından kalıcı siler (satırlar CASCADE)."""
        hdr = await self._session.get(
            VoucherEntryHeader,
            header_id,
            options=(selectinload(VoucherEntryHeader.lines),),
        )
        if not hdr:
            raise ValueError("Fiş bulunamadı.")
        if hdr.status not in ("DRAFT", "CANCELLED"):
            raise ValueError(
                "Yalnızca taslak veya iptal edilmiş belgeler silinebilir. Onaylı belgeyi önce iptal edin.",
            )
        await self._session.delete(hdr)
        await self._session.flush()

    async def patch_posted_header(
        self,
        header_id: uuid.UUID,
        body: VoucherEntryHeaderPatch,
    ) -> VoucherEntryHeader:
        """Taslak dışı (onaylı / iptal) belgede seri, tarih ve açıklama düzeltmesi."""
        hdr = await self._session.get(
            VoucherEntryHeader,
            header_id,
            options=(selectinload(VoucherEntryHeader.lines),),
        )
        if not hdr:
            raise ValueError("Fiş bulunamadı.")
        if hdr.status not in ("APPROVED", "CANCELLED"):
            raise ValueError(
                "Başlık alanları bu uçta yalnızca onaylı veya iptal edilmiş belgelerde güncellenir. "
                "Taslak için taslak kaydını veya belgeyi güncelleyin.",
            )
        if (
            body.series_code is None
            and body.fiscal_year is None
            and body.document_date is None
            and body.document_time is None
            and body.header_text is None
        ):
            raise ValueError("Güncellenecek alan yok.")
        if body.series_code is not None and str(body.series_code).strip() != "":
            hdr.series_code = str(body.series_code).strip().upper()[:4]
        if body.fiscal_year is not None:
            hdr.fiscal_year = body.fiscal_year
        if body.document_date is not None:
            hdr.document_date = body.document_date
        if body.document_time is not None:
            hdr.document_time = body.document_time
        if body.header_text is not None:
            hdr.header_text = body.header_text
        await self._session.flush()
        return await self._reload_header_with_lines(hdr.id)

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
        fiscal_year: int | None = None,
        document_date_from: date | None = None,
        document_date_to: date | None = None,
        cash_journal_id: uuid.UUID | None = None,
        bank_account_id: uuid.UUID | None = None,
    ) -> list[VoucherEntryHeader]:
        q = select(VoucherEntryHeader).options(selectinload(VoucherEntryHeader.lines))
        if status:
            q = q.where(VoucherEntryHeader.status == status)
        if partner_id is not None:
            q = q.where(
                or_(
                    VoucherEntryHeader.partner_id == partner_id,
                    and_(
                        VoucherEntryHeader.voucher_type == "PARTNER_VIRMAN",
                        VoucherEntryHeader.counterparty_partner_id == partner_id,
                    ),
                ),
            )
        if only_with_partner:
            q = q.where(VoucherEntryHeader.partner_id.isnot(None))
        if fiscal_year is not None:
            q = q.where(VoucherEntryHeader.fiscal_year == fiscal_year)
        if document_date_from is not None:
            q = q.where(VoucherEntryHeader.document_date >= document_date_from)
        if document_date_to is not None:
            q = q.where(VoucherEntryHeader.document_date <= document_date_to)
        if cash_journal_id is not None:
            q = q.where(VoucherEntryHeader.cash_journal_id == cash_journal_id)
        if bank_account_id is not None:
            q = q.where(VoucherEntryHeader.bank_account_id == bank_account_id)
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
        - PARTNER_VIRMAN: borç cari → borç, alacak cari → alacak (aynı tutar, fiş başlığı TRY — iki BSEG satırı çifte toplanmaz).
        - Kasa/banka/gider fişinde cari seçiliyse: cari bacağı kasa/banka bacağının AYNASIDIR
          (zıt işaret). dc_indicator kasa/banka kenarını gösterir (B=para girişi/tahsilat,
          A=para çıkışı/ödeme); dolayısıyla cari kenar B → ALACAK (tahsilat borcu kapatır),
          A → BORÇ (ödeme tedarikçi alacağını kapatır). (2026-06-30 fix: önceden aynı işaret
          kullanılıyordu → tahsilat/ödeme cari bakiyeyi ters yöne hareket ettiriyordu.)
        Toplamlar şirket para biriminde (TRY); döviz belgede `amount_local` × `fx_rate` ile çevrilir.
        CB/CA: tutar satır toplamı (net+KDV) veya başlık. PI / PI iade: başlık brütü (satır KDV çarpanı yok).
        PARTNER_VIRMAN: yalnız başlık TRY (satır toplamı 2× olur).
        """
        _cari_types = _PARTNER_FAMILY_TYPES
        cari_line_sums = _partner_cari_fis_gross_line_sum_try_subquery()
        amt_hdr_try = _voucher_header_amount_try_expr()
        movement_try = _partner_movement_try_for_balance(cari_line_sums, amt_hdr_try)
        borc_expr = case(
            (VoucherEntryHeader.voucher_type.in_(list(_DEBIT_SIDE_TYPES)), movement_try),
            (
                and_(
                    VoucherEntryHeader.voucher_type.notin_(list(_cari_types)),
                    VoucherEntryHeader.partner_id.isnot(None),
                    VoucherEntryHeader.dc_indicator == "A",
                ),
                movement_try,
            ),
            else_=0,
        )
        alacak_expr = case(
            (VoucherEntryHeader.voucher_type.in_(list(_CREDIT_SIDE_TYPES)), movement_try),
            (
                and_(
                    VoucherEntryHeader.voucher_type.notin_(list(_cari_types)),
                    VoucherEntryHeader.partner_id.isnot(None),
                    VoucherEntryHeader.dc_indicator == "B",
                ),
                movement_try,
            ),
            else_=0,
        )
        base_where = [
            VoucherEntryHeader.status == "APPROVED",
            VoucherEntryHeader.partner_id.isnot(None),
            VoucherEntryHeader.voucher_type != "PARTNER_VIRMAN",
        ]
        if partner_id is not None:
            base_where.append(VoucherEntryHeader.partner_id == partner_id)

        stmt = (
            select(
                VoucherEntryHeader.partner_id,
                func.coalesce(func.sum(borc_expr), 0),
                func.coalesce(func.sum(alacak_expr), 0),
            )
            .outerjoin(cari_line_sums, cari_line_sums.c.header_id == VoucherEntryHeader.id)
            .where(*base_where)
            .group_by(VoucherEntryHeader.partner_id)
        )

        merged: dict[uuid.UUID, list[Decimal]] = {}

        def _acc(pid: uuid.UUID, b: Decimal, a: Decimal) -> None:
            if pid not in merged:
                merged[pid] = [Decimal("0"), Decimal("0")]
            merged[pid][0] += b
            merged[pid][1] += a

        result = await self._session.execute(stmt)
        for pid, borc, alacak in result.all():
            b = borc if isinstance(borc, Decimal) else Decimal(str(borc))
            a = alacak if isinstance(alacak, Decimal) else Decimal(str(alacak))
            _acc(pid, b, a)

        h = VoucherEntryHeader
        vir_base = [
            h.status == "APPROVED",
            h.voucher_type == "PARTNER_VIRMAN",
            h.partner_id.isnot(None),
            h.counterparty_partner_id.isnot(None),
        ]
        vir_borc_where = list(vir_base)
        vir_alac_where = list(vir_base)
        if partner_id is not None:
            vir_borc_where.append(h.partner_id == partner_id)
            vir_alac_where.append(h.counterparty_partner_id == partner_id)

        # Virman: iki BSEG aynı tutar → satır toplamı 2×; kümülatifte tek belge tutarı (başlık TRY) kullan.
        vir_try = func.coalesce(amt_hdr_try, 0)
        stmt_vir_borc = (
            select(h.partner_id, func.coalesce(func.sum(vir_try), 0))
            .where(*vir_borc_where)
            .group_by(h.partner_id)
        )
        res_b = await self._session.execute(stmt_vir_borc)
        for pid, m in res_b.all():
            mv = m if isinstance(m, Decimal) else Decimal(str(m))
            _acc(pid, mv, Decimal("0"))

        stmt_vir_alac = (
            select(h.counterparty_partner_id, func.coalesce(func.sum(vir_try), 0))
            .where(*vir_alac_where)
            .group_by(h.counterparty_partner_id)
        )
        res_a = await self._session.execute(stmt_vir_alac)
        for pid, m in res_a.all():
            if pid is None:
                continue
            mv = m if isinstance(m, Decimal) else Decimal(str(m))
            _acc(pid, Decimal("0"), mv)

        rows_out: list[dict[str, object]] = []
        for pid, pair in sorted(merged.items(), key=lambda x: str(x[0])):
            b, a = pair[0], pair[1]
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

    async def partner_voucher_balance_lines(
        self,
        *,
        partner_id: uuid.UUID,
    ) -> list[dict[str, object]]:
        """Onaylı fişlerde cariye düşen borç/alacak tutarı fiş bazında (özet kartı detayı).

        Mantık ``partner_voucher_balance_rows`` ile aynı; yalnızca gruplama yok.
        """
        _cari_types = _PARTNER_FAMILY_TYPES
        pid = partner_id
        cari_line_sums = _partner_cari_fis_gross_line_sum_try_subquery()
        amt_hdr_try = _voucher_header_amount_try_expr()
        movement_try = _partner_movement_try_for_balance(cari_line_sums, amt_hdr_try)
        # Virman fiş: satır toplamı 2 kalemle çifte; fiş başına tek tutar = başlık (TRY)
        vir_leg_try = func.coalesce(amt_hdr_try, 0)
        borc_expr = case(
            (VoucherEntryHeader.voucher_type.in_(list(_DEBIT_SIDE_TYPES)), movement_try),
            (
                and_(
                    VoucherEntryHeader.voucher_type == "PARTNER_VIRMAN",
                    VoucherEntryHeader.partner_id == pid,
                ),
                vir_leg_try,
            ),
            (
                and_(
                    VoucherEntryHeader.voucher_type.notin_(list(_cari_types)),
                    VoucherEntryHeader.partner_id.isnot(None),
                    VoucherEntryHeader.dc_indicator == "A",
                ),
                movement_try,
            ),
            else_=0,
        )
        alacak_expr = case(
            (VoucherEntryHeader.voucher_type.in_(list(_CREDIT_SIDE_TYPES)), movement_try),
            (
                and_(
                    VoucherEntryHeader.voucher_type == "PARTNER_VIRMAN",
                    VoucherEntryHeader.counterparty_partner_id == pid,
                ),
                vir_leg_try,
            ),
            (
                and_(
                    VoucherEntryHeader.voucher_type.notin_(list(_cari_types)),
                    VoucherEntryHeader.partner_id.isnot(None),
                    VoucherEntryHeader.dc_indicator == "B",
                ),
                movement_try,
            ),
            else_=0,
        )
        stmt = (
            select(
                VoucherEntryHeader.id,
                VoucherEntryHeader.document_date,
                VoucherEntryHeader.due_date,
                VoucherEntryHeader.fiscal_year,
                VoucherEntryHeader.series_code,
                VoucherEntryHeader.document_number_10,
                VoucherEntryHeader.voucher_type,
                VoucherEntryHeader.header_text,
                VoucherEntryHeader.currency_code,
                VoucherEntryHeader.amount_local,
                borc_expr,
                alacak_expr,
            )
            .outerjoin(cari_line_sums, cari_line_sums.c.header_id == VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.status == "APPROVED",
                or_(
                    VoucherEntryHeader.partner_id == pid,
                    and_(
                        VoucherEntryHeader.voucher_type == "PARTNER_VIRMAN",
                        VoucherEntryHeader.counterparty_partner_id == pid,
                    ),
                ),
            )
            .order_by(
                VoucherEntryHeader.document_date.desc(),
                VoucherEntryHeader.created_at.desc(),
            )
        )
        result = await self._session.execute(stmt)
        rows_out: list[dict[str, object]] = []
        for row in result.all():
            (
                vid,
                doc_date,
                due_dt,
                fy,
                series,
                doc_no,
                vtype,
                hdr_text,
                ccy,
                amt,
                borc,
                alacak,
            ) = row
            b = borc if isinstance(borc, Decimal) else Decimal(str(borc))
            a = alacak if isinstance(alacak, Decimal) else Decimal(str(alacak))
            if b == 0 and a == 0:
                continue
            net = b - a
            rows_out.append(
                {
                    "voucher_id": vid,
                    "document_date": doc_date,
                    "due_date": due_dt,
                    "fiscal_year": fy,
                    "series_code": series,
                    "document_number_10": doc_no,
                    "voucher_type": vtype,
                    "header_text": hdr_text,
                    "currency_code": ccy,
                    "amount_local": amt,
                    "borc_local": b,
                    "alacak_local": a,
                    "net_local": net,
                },
            )
        return rows_out

    async def all_partner_voucher_balance_lines(self) -> list[dict[str, object]]:
        """Tüm cari hareketleri (yaşlandırma raporu için).

        Her satır bir fiş × cari kenarı (PARTNER_VIRMAN iki kenarda ayrı satır olur);
        ``partner_id`` ve ``due_date`` dahil, borç/alacak/net hesaplanmış.
        """
        cari_line_sums = _partner_cari_fis_gross_line_sum_try_subquery()
        amt_hdr_try = _voucher_header_amount_try_expr()
        movement_try = _partner_movement_try_for_balance(cari_line_sums, amt_hdr_try)
        vir_leg_try = func.coalesce(amt_hdr_try, 0)

        rows_out: list[dict[str, object]] = []

        async def _collect(partner_col, *, is_counterparty: bool) -> None:
            # Virman: ana partner kenarı borç olur; counterparty kenarı alacak olur.
            virman_borc_branch = (
                []
                if is_counterparty
                else [(VoucherEntryHeader.voucher_type == "PARTNER_VIRMAN", vir_leg_try)]
            )
            virman_alacak_branch = (
                [(VoucherEntryHeader.voucher_type == "PARTNER_VIRMAN", vir_leg_try)]
                if is_counterparty
                else []
            )
            borc_expr = case(
                (VoucherEntryHeader.voucher_type.in_(list(_DEBIT_SIDE_TYPES)), movement_try),
                *virman_borc_branch,
                (
                    and_(
                        VoucherEntryHeader.voucher_type.notin_(list(_PARTNER_FAMILY_TYPES)),
                        VoucherEntryHeader.partner_id.isnot(None),
                        VoucherEntryHeader.dc_indicator == "A",
                    ),
                    movement_try,
                ),
                else_=0,
            )
            alacak_expr = case(
                (VoucherEntryHeader.voucher_type.in_(list(_CREDIT_SIDE_TYPES)), movement_try),
                *virman_alacak_branch,
                (
                    and_(
                        VoucherEntryHeader.voucher_type.notin_(list(_PARTNER_FAMILY_TYPES)),
                        VoucherEntryHeader.partner_id.isnot(None),
                        VoucherEntryHeader.dc_indicator == "B",
                    ),
                    movement_try,
                ),
                else_=0,
            )
            stmt = (
                select(
                    partner_col.label("partner_id"),
                    VoucherEntryHeader.id,
                    VoucherEntryHeader.document_date,
                    VoucherEntryHeader.due_date,
                    VoucherEntryHeader.fiscal_year,
                    VoucherEntryHeader.series_code,
                    VoucherEntryHeader.document_number_10,
                    VoucherEntryHeader.voucher_type,
                    VoucherEntryHeader.header_text,
                    VoucherEntryHeader.currency_code,
                    VoucherEntryHeader.amount_local,
                    borc_expr,
                    alacak_expr,
                )
                .outerjoin(cari_line_sums, cari_line_sums.c.header_id == VoucherEntryHeader.id)
                .where(
                    VoucherEntryHeader.status == "APPROVED",
                    partner_col.isnot(None),
                    *(
                        [VoucherEntryHeader.voucher_type == "PARTNER_VIRMAN"]
                        if is_counterparty
                        else []
                    ),
                )
            )
            result = await self._session.execute(stmt)
            for row in result.all():
                (
                    pid,
                    vid,
                    doc_date,
                    due_dt,
                    fy,
                    series,
                    doc_no,
                    vtype,
                    hdr_text,
                    ccy,
                    amt,
                    borc,
                    alacak,
                ) = row
                b = borc if isinstance(borc, Decimal) else Decimal(str(borc))
                a = alacak if isinstance(alacak, Decimal) else Decimal(str(alacak))
                if b == 0 and a == 0:
                    continue
                rows_out.append(
                    {
                        "partner_id": pid,
                        "voucher_id": vid,
                        "document_date": doc_date,
                        "due_date": due_dt,
                        "fiscal_year": fy,
                        "series_code": series,
                        "document_number_10": doc_no,
                        "voucher_type": vtype,
                        "header_text": hdr_text,
                        "currency_code": ccy,
                        "amount_local": amt,
                        "borc_local": b,
                        "alacak_local": a,
                        "net_local": b - a,
                    },
                )

        await _collect(VoucherEntryHeader.partner_id, is_counterparty=False)
        await _collect(VoucherEntryHeader.counterparty_partner_id, is_counterparty=True)
        return rows_out

    async def cash_journal_voucher_balance_rows(self) -> list[dict[str, object]]:
        """Onaylı fişlerden kasa defteri bazında borç / alacak / bakiye (yerel para).

        dc_indicator B → kasa borç hareketi, A → alacak. VIRMAN fişinde dc boşsa
        virman_from_bank=True (Banka → Kasa) iken kasa girişi (borç),
        False (Kasa → Banka) iken kasa çıkışı (alacak) varsayılır.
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
                    vfb.is_(True),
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
                    vfb.is_(False),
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

        dc_indicator B → borç, A → alacak. VIRMAN'da dc boşsa: virman_from_bank=False
        (Kasa → Banka) bankaya giriş (borç), True (Banka → Kasa) bankadan çıkış (alacak).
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
                    vfb.is_(False),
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
                    vfb.is_(True),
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
