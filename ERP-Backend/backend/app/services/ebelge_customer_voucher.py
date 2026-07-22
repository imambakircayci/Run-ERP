"""e-Belge'den kesilen satış faturasını cariye işler (satış faturası cari fişi).

Satınalma faturası (`SUPPLIER_PURCHASE_INVOICE`, seri PI, cari ALACAK) ile simetrik:
buradaki fatura MÜŞTERİYE kesilir → `CUSTOMER_SALES_INVOICE` (seri SF, cari BORÇ).
Yönü `voucher_type` belirler; ayrıca işaret verilmez (bkz. voucher_entry_service).

Kural (kullanıcı): fiş YALNIZCA belge GİB'e gönderildiğinde atılır (taslakta DEĞİL).
`AUTO_EBELGE_INVOICE:{nes_uuid}` marker'ı çift kaydı önler: aynı belge ikinci kez
işlenmeye çalışılırsa (ör. taslak→gönder ayrı yoldan) tekrar fiş atılmaz.
"""

from __future__ import annotations

import uuid as uuidlib
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.finance.voucher_entry import VoucherEntryHeader
from app.models.partner import Partner
from app.schemas.ebelge import EBelgeCreateRequest
from app.schemas.voucher_entry import TotalMoneyIn, VoucherEntryCreate, VoucherLineIn
from app.services.accounting_setup_service import AccountingSetupService
from app.services.voucher_entry_service import VoucherEntryService


def ebelge_invoice_marker(nes_uuid: str) -> str:
    return f"AUTO_EBELGE_INVOICE:{nes_uuid}"


def _line_totals(req: EBelgeCreateRequest) -> tuple[Decimal, Decimal]:
    """(matrah, KDV) — iskonto sonrası. CreateInvoiceView'daki hesapla birebir aynı."""
    net = Decimal("0")
    vat = Decimal("0")
    for ln in req.lines:
        gross = Decimal(str(ln.quantity)) * Decimal(str(ln.unit_price))
        disc = gross * Decimal(str(ln.discount_rate or 0)) / Decimal("100")
        ext = gross - disc
        net += ext
        vat += ext * Decimal(str(ln.vat_rate or 0)) / Decimal("100")
    q = Decimal("0.01")
    return net.quantize(q, ROUND_HALF_UP), vat.quantize(q, ROUND_HALF_UP)


async def _resolve_partner(session: AsyncSession, req: EBelgeCreateRequest) -> Partner | None:
    if req.partner_id is not None:
        p = await session.get(Partner, req.partner_id)
        if p is not None:
            return p
    vkn = (req.customer_vkn or "").strip()
    if not vkn:
        return None
    return (await session.execute(select(Partner).where(Partner.tax_id == vkn))).scalars().first()


async def post_customer_invoice_voucher(
    session: AsyncSession,
    req: EBelgeCreateRequest,
    *,
    nes_uuid: str,
    invoice_no: str,
    user_id: uuidlib.UUID | None,
) -> dict:
    """GİB'e gönderilmiş e-faturayı cariye satış faturası (borç) olarak işler.

    Best-effort: cari/şube yoksa ya da fiş hatası olursa e-fatura gönderimi GERİ
    ALINMAZ (belge GİB'e gitti); durum sözlük olarak döner ve UI kullanıcıyı uyarır.
    """
    partner = await _resolve_partner(session, req)
    if partner is None:
        return {"posted": False, "reason": "no_partner",
                "message": f"'{req.customer_vkn}' VKN'li cari bulunamadı; fatura GİB'e gitti ama cariye işlenemedi."}

    # Çift kayıt koruması — bu NES belgesi zaten işlenmiş mi?
    marker = ebelge_invoice_marker(nes_uuid)
    exists = (
        await session.execute(
            select(VoucherEntryHeader.id).where(
                VoucherEntryHeader.voucher_type == "CUSTOMER_SALES_INVOICE",
                VoucherEntryHeader.bank_counterparty_label.ilike(f"{marker}%"),
            ).limit(1)
        )
    ).scalar_one_or_none()
    if exists:
        return {"posted": True, "already": True, "message": "Bu fatura cariye zaten işlenmiş."}

    branch = await AccountingSetupService(session).get_default_branch()
    if branch is None:
        return {"posted": False, "reason": "no_branch",
                "message": "Varsayılan şube tanımlı değil; fatura GİB'e gitti ama cariye işlenemedi."}

    net, vat = _line_totals(req)
    gross = (net + vat).quantize(Decimal("0.01"), ROUND_HALF_UP)
    if gross <= 0:
        return {"posted": False, "reason": "zero_amount", "message": "Fatura tutarı sıfır; cari fişi atlanmadı."}

    ccy = (req.currency or "TRY").strip().upper()[:3] or "TRY"
    fx = Decimal(str(req.exchange_rate)) if req.exchange_rate else Decimal("1")
    if fx <= 0:
        fx = Decimal("1")
    try:
        issue = datetime.strptime((req.issue_date or "")[:10], "%Y-%m-%d").date()
    except ValueError:
        issue = date.today()
    due = None
    if req.due_date:
        try:
            due = datetime.strptime(req.due_date[:10], "%Y-%m-%d").date()
        except ValueError:
            due = None

    lines_in = [
        VoucherLineIn(line_no=1, description=f"Satış faturası matrah | {invoice_no}"[:500],
                      vat_rate=None, amount_local=net, maturity_date=due),
    ]
    if vat > 0:
        lines_in.append(
            VoucherLineIn(line_no=2, description=f"Satış faturası KDV | {invoice_no}"[:500],
                          vat_rate=None, amount_local=vat, maturity_date=due),
        )

    body = VoucherEntryCreate(
        branch_id=branch.id,
        voucher_type="CUSTOMER_SALES_INVOICE",  # cari BORÇ yönü (müşteri bize borçlu)
        series_code="SF",
        fiscal_year=issue.year,
        document_date=issue,
        total_money=TotalMoneyIn(currency_code=ccy, fx_rate=fx, amount_local=gross),
        partner_id=partner.id,
        header_text=f"e-Fatura {invoice_no}",
        bank_counterparty_label=f"{marker}|INVOICE_NO:{invoice_no}"[:255],
        due_date=due,
        lines=lines_in,
    )
    try:
        await VoucherEntryService(session).create_posted(body, user_id=user_id)
    except Exception as exc:  # noqa: BLE001 — e-fatura gitti, fiş hatası gönderimi geri almamalı
        return {"posted": False, "reason": "voucher_error", "message": f"Cari fişi oluşturulamadı: {exc}"[:220]}

    return {"posted": True, "partner_id": str(partner.id), "partner_name": partner.legal_name or partner.search_name,
            "amount": str(gross), "message": f"Cariye işlendi: {partner.legal_name or partner.search_name} · {gross} {ccy}"}
