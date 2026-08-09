"""POS terminal/defter servisi — CRUD + tahsilat fişi (komisyon dahil)."""

from __future__ import annotations

import re
import uuid
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.bank_account import BankAccount
from app.models.finance.pos_terminal import PosTerminal
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.schemas.pos import PosReceiptCreate, PosSettleRequest, PosTerminalCreate, PosTerminalPatch

POS_HEADER_MARKER = "POS:"
PENDING_MARKER = "[BEKLEYEN]"
SETTLED_MARKER = "[AKTARILDI]"
COMMISSION_MARKER = "· komisyon"

_POS_CODE_RE = re.compile(r"^POS:([A-Z0-9_\-]+)")


def pos_header_text(terminal_code: str, user_text: str | None, *, pending: bool = False) -> str:
    """`POS:<CODE> · <kullanıcı açıklaması> [BEKLEYEN]` formatında header_text üretir.

    POS hareketleri listesi `LIKE 'POS:%'` filtresiyle bu marker'a göre çalışır.
    `pending=True` iken sonuna `[BEKLEYEN]` marker'ı eklenir; bankaya aktarma sonrası
    `_strip_pending_marker()` ile kaldırılır.
    """
    base = f"{POS_HEADER_MARKER}{terminal_code}"
    if user_text and user_text.strip():
        base = f"{base} · {user_text.strip()}"
    if pending:
        base = f"{base} {PENDING_MARKER}"
    return base


def extract_pos_code(header_text: str | None) -> str | None:
    """Header text içinden POS kodunu çıkar (örn. 'POS:GAR-POS · ...' → 'GAR-POS')."""
    if not header_text:
        return None
    m = _POS_CODE_RE.match(header_text.strip())
    return m.group(1) if m else None


def is_pending(header_text: str | None) -> bool:
    return bool(header_text and PENDING_MARKER in header_text)


def is_commission_voucher(header_text: str | None) -> bool:
    return bool(header_text and COMMISSION_MARKER in header_text)


class PosService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ---------------- CRUD: pos terminals ----------------

    async def list_terminals(self, *, active_only: bool = False) -> list[PosTerminal]:
        stmt = select(PosTerminal)
        if active_only:
            stmt = stmt.where(PosTerminal.is_active.is_(True))
        stmt = stmt.order_by(PosTerminal.code.asc())
        res = await self._session.execute(stmt)
        return list(res.scalars().all())

    async def get_terminal(self, terminal_id: uuid.UUID) -> PosTerminal | None:
        return await self._session.get(PosTerminal, terminal_id)

    async def create_terminal(self, body: PosTerminalCreate) -> PosTerminal:
        existing = await self._session.execute(
            select(PosTerminal).where(PosTerminal.code == body.code),
        )
        if existing.scalar_one_or_none() is not None:
            raise ValueError(f"'{body.code}' kodlu POS terminali zaten kayıtlı.")
        row = PosTerminal(
            code=body.code.strip().upper(),
            name=body.name.strip(),
            bank_name=(body.bank_name or None),
            terminal_no=(body.terminal_no or None),
            branch_id=body.branch_id,
            settlement_bank_account_id=body.settlement_bank_account_id,
            commission_type=body.commission_type,
            commission_rate=body.commission_rate,
            commission_fixed=body.commission_fixed,
            settlement_days=body.settlement_days,
            currency_code=body.currency_code.upper(),
            is_active=body.is_active,
            note=body.note,
        )
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def patch_terminal(
        self,
        terminal_id: uuid.UUID,
        body: PosTerminalPatch,
    ) -> PosTerminal:
        row = await self.get_terminal(terminal_id)
        if row is None:
            raise ValueError("POS terminali bulunamadı.")
        data = body.model_dump(exclude_unset=True)
        for k, v in data.items():
            setattr(row, k, v)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    # ---------------- POS receipt (komisyon dahil) ----------------

    def _compute_commission(
        self,
        terminal: PosTerminal,
        gross: Decimal,
        *,
        override: Decimal | None = None,
    ) -> Decimal:
        if override is not None:
            return override
        if terminal.commission_type == "fixed":
            return Decimal(terminal.commission_fixed or 0)
        rate = Decimal(terminal.commission_rate or 0)
        return (gross * rate / Decimal("100")).quantize(Decimal("0.01"))

    async def create_receipt(
        self,
        body: PosReceiptCreate,
        *,
        created_by: uuid.UUID | None = None,
    ) -> dict:
        """POS tahsilat fişini ve (auto_settle ise) komisyon giderini atomik yazar."""
        terminal = await self.get_terminal(body.pos_terminal_id)
        if terminal is None:
            raise ValueError("POS terminali bulunamadı.")
        if not terminal.is_active:
            raise ValueError("Pasif POS terminaline fiş kaydedilemez.")
        if terminal.settlement_bank_account_id is None:
            raise ValueError(
                "POS terminalinin mutabakat banka hesabı tanımlanmadı; tahsilat oluşturulamıyor.",
            )

        bank: BankAccount | None = await self._session.get(
            BankAccount,
            terminal.settlement_bank_account_id,
        )
        if bank is None:
            raise ValueError("Mutabakat banka hesabı bulunamadı.")

        currency = terminal.currency_code or "TRY"
        gross = Decimal(body.gross_amount)
        commission = self._compute_commission(
            terminal,
            gross,
            override=body.override_commission,
        )
        if commission < 0:
            commission = Decimal("0")
        if commission > gross:
            raise ValueError("Komisyon brüt tutardan büyük olamaz.")

        fiscal_year = body.document_date.year

        # Valör tarihi: kullanıcı verdi → onu kullan; vermediyse settlement_days üzerinden hesapla.
        value_date = body.value_date or (
            body.document_date + timedelta(days=int(terminal.settlement_days or 0))
        )

        pending = not body.auto_settle

        # 1) Brüt tutar bankaya tahsilat (pending ise [BEKLEYEN] marker'ı eklenir)
        receipt = VoucherEntryHeader(
            branch_id=terminal.branch_id,
            voucher_type="CASH_RECEIPT",
            status="APPROVED",
            series_code="POS",
            fiscal_year=fiscal_year,
            document_date=body.document_date,
            currency_code=currency,
            fx_rate=Decimal("1"),
            amount_local=gross,
            partner_id=body.partner_id,
            bank_account_id=terminal.settlement_bank_account_id,
            header_text=pos_header_text(terminal.code, body.header_text, pending=pending),
            # POS tahsilatı bankaya para GİRİŞİdir → banka kenarı borç ("B");
            # cari kenar aynasıdır (ALACAK, alacağı azaltır).
            dc_indicator="B",
            due_date=value_date,
            created_by=created_by,
        )
        self._session.add(receipt)
        await self._session.flush()
        await self._session.refresh(receipt)

        commission_voucher_id: uuid.UUID | None = None
        if body.auto_settle and commission > 0:
            commission_v = VoucherEntryHeader(
                branch_id=terminal.branch_id,
                voucher_type="EXPENSE",
                status="APPROVED",
                series_code="POS",
                fiscal_year=fiscal_year,
                document_date=body.document_date,
                currency_code=currency,
                fx_rate=Decimal("1"),
                amount_local=commission,
                bank_account_id=terminal.settlement_bank_account_id,
                expense_settlement_type="BANK",
                header_text=pos_header_text(
                    terminal.code,
                    (body.header_text or "") + " " + COMMISSION_MARKER.replace("· ", ""),
                ),
                # Komisyon bankadan para ÇIKIŞIdır → "A".
                dc_indicator="A",
                due_date=value_date,
                created_by=created_by,
            )
            self._session.add(commission_v)
            await self._session.flush()
            await self._session.refresh(commission_v)
            commission_voucher_id = commission_v.id

        return {
            "receipt_voucher_id": receipt.id,
            "commission_voucher_id": commission_voucher_id,
            "pos_terminal_id": terminal.id,
            "gross_amount": gross,
            "commission_amount": commission,
            "net_amount": gross - commission,
            "value_date": value_date,
            "status": "BEKLEYEN" if pending else "AKTARILDI",
        }

    # ---------------- Settle (bankaya transfer) ----------------

    async def settle_receipt(
        self,
        voucher_id: uuid.UUID,
        body: PosSettleRequest,
        *,
        created_by: uuid.UUID | None = None,
    ) -> dict:
        """BEKLEYEN POS receipt'i bankaya aktarır: komisyon EXPENSE voucher'ı yazar +
        receipt header_text'inden [BEKLEYEN] marker'ını çıkarır."""
        receipt: VoucherEntryHeader | None = await self._session.get(
            VoucherEntryHeader,
            voucher_id,
        )
        if receipt is None:
            raise ValueError("POS receipt voucher'ı bulunamadı.")
        if not is_pending(receipt.header_text):
            raise ValueError("Bu POS receipt'i zaten aktarılmış veya BEKLEYEN değil.")
        pos_code = extract_pos_code(receipt.header_text)
        if not pos_code:
            raise ValueError("POS receipt'i içinde POS kodu çözülemedi.")

        # POS terminalini bul (kod ile)
        res = await self._session.execute(
            select(PosTerminal).where(PosTerminal.code == pos_code),
        )
        terminal = res.scalar_one_or_none()
        if terminal is None:
            raise ValueError(f"'{pos_code}' kodlu POS terminali bulunamadı.")

        gross = Decimal(receipt.amount_local)
        commission = self._compute_commission(
            terminal,
            gross,
            override=body.override_commission,
        )
        if commission < 0:
            commission = Decimal("0")
        if commission > gross:
            raise ValueError("Komisyon brüt tutardan büyük olamaz.")

        settle_date = body.settle_date or date.today()

        commission_voucher_id: uuid.UUID | None = None
        if commission > 0:
            commission_v = VoucherEntryHeader(
                branch_id=terminal.branch_id,
                voucher_type="EXPENSE",
                status="APPROVED",
                series_code="POS",
                fiscal_year=settle_date.year,
                document_date=settle_date,
                currency_code=receipt.currency_code,
                fx_rate=Decimal("1"),
                amount_local=commission,
                bank_account_id=terminal.settlement_bank_account_id,
                expense_settlement_type="BANK",
                header_text=pos_header_text(
                    terminal.code,
                    COMMISSION_MARKER.replace("· ", ""),
                ),
                # Komisyon bankadan para ÇIKIŞIdır → "A".
                dc_indicator="A",
                due_date=settle_date,
                created_by=created_by,
            )
            self._session.add(commission_v)
            await self._session.flush()
            await self._session.refresh(commission_v)
            commission_voucher_id = commission_v.id

        # Receipt header_text'inden [BEKLEYEN] kaldır, [AKTARILDI] ekle
        new_text = (receipt.header_text or "").replace(PENDING_MARKER, SETTLED_MARKER).strip()
        receipt.header_text = new_text
        await self._session.flush()
        await self._session.refresh(receipt)

        return {
            "receipt_voucher_id": receipt.id,
            "commission_voucher_id": commission_voucher_id,
            "pos_terminal_id": terminal.id,
            "gross_amount": gross,
            "commission_amount": commission,
            "net_amount": gross - commission,
            "value_date": receipt.due_date,
            "status": "AKTARILDI",
        }

    # ---------------- POS movements ----------------

    async def list_movements(
        self,
        *,
        terminal_id: uuid.UUID | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        limit: int = 500,
    ) -> list[VoucherEntryHeader]:
        stmt = select(VoucherEntryHeader).where(
            VoucherEntryHeader.header_text.like(f"{POS_HEADER_MARKER}%"),
        )
        if terminal_id is not None:
            terminal = await self.get_terminal(terminal_id)
            if terminal is None:
                return []
            stmt = stmt.where(
                VoucherEntryHeader.header_text.like(
                    f"{POS_HEADER_MARKER}{terminal.code}%",
                ),
            )
        if date_from is not None:
            stmt = stmt.where(VoucherEntryHeader.document_date >= date_from)
        if date_to is not None:
            stmt = stmt.where(VoucherEntryHeader.document_date <= date_to)
        stmt = stmt.order_by(VoucherEntryHeader.document_date.desc()).limit(limit)
        res = await self._session.execute(stmt)
        return list(res.scalars().all())
