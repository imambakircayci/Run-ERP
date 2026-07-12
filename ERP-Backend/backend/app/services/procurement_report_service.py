"""Satınalma raporu — sunucu tarafı toplam (tüm kayıtlar, kapsız).

Uçtan uca yaşam döngüsünü tek yerde toplar: talep → sipariş → mal kabul →
tedarikçi faturası (SAF) → açık kalemler → e-Fatura eşleştirme → iade →
tedarikçi kırılımı. Frontend rapor ekranı bunu tüketir.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.ebelge_incoming_match import EBelgeIncomingMatch
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.models.inventory.material_master import MaterialMaster
from app.models.partner import Partner
from app.models.procurement.purchase_order_header import PurchaseOrderHeader
from app.models.procurement.purchase_order_line import PurchaseOrderLine
from app.models.procurement.purchase_receipt_header import PurchaseReceiptHeader
from app.models.procurement.purchase_requisition_header import PurchaseRequisitionHeader

# 3'lü mutabakat fiyat toleransı (sipariş ↔ fatura birim fiyatı): %1
_THREE_WAY_PRICE_TOL = Decimal("0.01")

_Z = Decimal("0")


def _d(v: Any) -> Decimal:
    try:
        return Decimal(str(v)) if v is not None else _Z
    except Exception:
        return _Z


def _money(d: Decimal) -> str:
    return str(d.quantize(Decimal("0.01")))


def _receipt_gross(h: PurchaseReceiptHeader) -> Decimal:
    total = _Z
    for ln in h.lines:
        net = _d(ln.line_amount)
        vat = _d(ln.vat_rate_percent)
        otv = _d(ln.additional_tax_rate_percent)
        total += net + net * vat / Decimal("100") + net * otv / Decimal("100")
    return total


def _order_gross(h: PurchaseOrderHeader) -> Decimal:
    return sum((_d(ln.ordered_quantity) * _d(ln.unit_price) for ln in h.lines), _Z)


def _partner_label(p: Partner | None) -> str:
    if p is None:
        return "—"
    if p.legal_name:
        return p.legal_name
    full = " ".join(x for x in [p.first_name, p.last_name] if x).strip()
    return full or p.search_name or p.code or "—"


class ProcurementReportService:
    def __init__(self, session: AsyncSession) -> None:
        self.s = session

    async def _payables(self) -> dict[str, Any]:
        """Fatura sonrası ödeme görünümü — açık tedarikçi borcu + vade durumu.

        Anlık bir görüntüdür (dönem filtresine tabi değil). Mevcut cari/voucher
        altyapısı yeniden kullanılır; yeni ödeme mekanizması üretilmez:
        - Açık borç (ödeme-farkında): onaylı fişlerden cari bakiye (alacak−borç>0).
          Ödemeler (PARTNER_DEBIT / kasa / banka) ve iadeler bakiyeyi azaltır.
        - Vade durumu (fatura vadesi bazlı): SUPPLIER_PURCHASE_INVOICE fişlerinin
          ``due_date``'ine göre vadesi geçen / 30 gün içinde yaklaşan brüt tutar.
        """
        from app.services.voucher_entry_service import VoucherEntryService

        today = date.today()
        rows = await VoucherEntryService(self.s).partner_voucher_balance_rows()
        # bakiye = borç − alacak; tedarikçiye borçluysak alacak baskın → açık borç = −bakiye.
        supplier_open: dict[Any, Decimal] = {}
        for r in rows:
            open_amt = -_d(r["bakiye"])
            if open_amt > _Z:
                supplier_open[r["partner_id"]] = open_amt

        pmap: dict[Any, Partner] = {}
        if supplier_open:
            prows = (
                await self.s.execute(select(Partner).where(Partner.id.in_(supplier_open.keys())))
            ).scalars().all()
            pmap = {p.id: p for p in prows}
        # Yalnız tedarikçi carileri (müşteri fazla ödemesi vb. hariç).
        open_items = [
            (pid, amt) for pid, amt in supplier_open.items() if pmap.get(pid) and pmap[pid].is_supplier
        ]
        open_total = sum((amt for _, amt in open_items), _Z)
        top = sorted(open_items, key=lambda x: x[1], reverse=True)[:8]

        due_q = select(
            VoucherEntryHeader.due_date,
            func.coalesce(VoucherEntryHeader.gross_amount, VoucherEntryHeader.amount_local),
        ).where(
            VoucherEntryHeader.voucher_type == "SUPPLIER_PURCHASE_INVOICE",
            VoucherEntryHeader.status == "APPROVED",
            VoucherEntryHeader.due_date.isnot(None),
        )
        horizon = today + timedelta(days=30)
        overdue_amt, overdue_cnt = _Z, 0
        due_soon_amt, due_soon_cnt = _Z, 0
        for dd, amt in (await self.s.execute(due_q)).all():
            a = _d(amt)
            if dd < today:
                overdue_amt += a
                overdue_cnt += 1
            elif dd <= horizon:
                due_soon_amt += a
                due_soon_cnt += 1

        return {
            "open_total": _money(open_total),
            "supplier_count": len(open_items),
            "top": [{"name": _partner_label(pmap.get(pid)), "open": _money(amt)} for pid, amt in top],
            "overdue": {"count": overdue_cnt, "amount": _money(overdue_amt)},
            "due_soon": {"count": due_soon_cnt, "amount": _money(due_soon_amt)},
        }

    async def _three_way(
        self,
        invoiced: list[PurchaseReceiptHeader],
        partners: dict[Any, Partner],
    ) -> dict[str, Any]:
        """3'lü mutabakat (sipariş ↔ mal kabul ↔ fatura) — fiyat sapması analizi.

        Bu sistemde faturalanan miktar = mal kabul miktarı (snapshot miktarı
        değiştirmez), bu yüzden anlamlı kontrol fiyat farkıdır: tedarikçinin
        faturaladığı birim fiyat (``supplier_invoice_unit_price``, yoksa MAK
        ``unit_price``) ile sipariş satırı birim fiyatı (``PurchaseOrderLine.unit_price``)
        karşılaştırılır. Sapma yalnız raporlanır — yazma yolu bloklanmaz.
        """
        po_line_ids = {
            ln.purchase_order_line_id for r in invoiced for ln in r.lines if ln.purchase_order_line_id
        }
        po_price: dict[Any, Decimal] = {}
        if po_line_ids:
            rows = (
                await self.s.execute(
                    select(PurchaseOrderLine.id, PurchaseOrderLine.unit_price).where(
                        PurchaseOrderLine.id.in_(po_line_ids)
                    )
                )
            ).all()
            po_price = {pid: _d(up) for pid, up in rows}

        linked_lines = ok_lines = deviation_lines = 0
        orderless_invoiced = 0
        variance_total = _Z
        per_receipt: list[tuple[Decimal, str, str]] = []  # (abs_variance, doc, supplier)

        for r in invoiced:
            has_link = False
            r_variance = _Z
            r_has_dev = False
            for ln in r.lines:
                pid = ln.purchase_order_line_id
                if not pid or pid not in po_price:
                    continue
                has_link = True
                linked_lines += 1
                pp = po_price[pid]
                inv_price = _d(
                    ln.supplier_invoice_unit_price
                    if ln.supplier_invoice_unit_price is not None
                    else ln.unit_price
                )
                if pp > 0 and abs(inv_price - pp) / pp > _THREE_WAY_PRICE_TOL:
                    deviation_lines += 1
                    r_has_dev = True
                    diff = (inv_price - pp) * _d(ln.quantity)
                    variance_total += diff
                    r_variance += diff
                else:
                    ok_lines += 1
            if not has_link:
                orderless_invoiced += 1
            elif r_has_dev:
                per_receipt.append(
                    (abs(r_variance), r.purchase_invoice_document_no or r.document_no or str(r.id)[:8],
                     _partner_label(partners.get(r.partner_id))),
                )

        per_receipt.sort(key=lambda x: x[0], reverse=True)
        return {
            "linked_lines": linked_lines,
            "ok_lines": ok_lines,
            "deviation_lines": deviation_lines,
            "orderless_invoiced": orderless_invoiced,
            "variance_amount": _money(variance_total),
            "deviations": [
                {"document_no": doc, "supplier": sup, "variance": _money(v)}
                for v, doc, sup in per_receipt[:8]
            ],
        }

    async def _detail(
        self,
        *,
        posted: list[PurchaseReceiptHeader],
        uninvoiced: list[PurchaseReceiptHeader],
        orders: list[PurchaseOrderHeader],
        returns: list[PurchaseReceiptHeader],
        partners: dict[Any, Partner],
        months: list[tuple[int, int]],
    ) -> dict[str, Any]:
        """Detaylı rapor blokları: aging kovaları, tedarikçi detay, açık kalem listeleri,
        en çok alınan malzemeler, aylık detay tablosu."""
        from app.services.voucher_entry_service import VoucherEntryService

        today = date.today()

        # ── Yaşlandırma (aging) kovaları — SUPPLIER_PURCHASE_INVOICE vade bazlı ──
        due_q = select(
            VoucherEntryHeader.due_date,
            func.coalesce(VoucherEntryHeader.gross_amount, VoucherEntryHeader.amount_local),
        ).where(
            VoucherEntryHeader.voucher_type == "SUPPLIER_PURCHASE_INVOICE",
            VoucherEntryHeader.status == "APPROVED",
            VoucherEntryHeader.due_date.isnot(None),
        )
        buckets = {k: [0, _Z] for k in ("not_due", "d0_30", "d31_60", "d61_90", "d90_plus")}
        for dd, amt in (await self.s.execute(due_q)).all():
            a = _d(amt)
            if dd >= today:
                key = "not_due"
            else:
                od = (today - dd).days
                key = "d0_30" if od <= 30 else "d31_60" if od <= 60 else "d61_90" if od <= 90 else "d90_plus"
            buckets[key][0] += 1
            buckets[key][1] += a
        aging_buckets = {k: {"count": v[0], "amount": _money(v[1])} for k, v in buckets.items()}

        # ── Tedarikçi açık borç haritası (ödeme-farkında) ──
        bal_rows = await VoucherEntryService(self.s).partner_voucher_balance_rows()
        open_pay = {r["partner_id"]: max(_Z, -_d(r["bakiye"])) for r in bal_rows}

        # ── Tedarikçi detay tablosu ──
        sd: dict[Any, dict[str, Any]] = {}
        for r in posted:
            row = sd.setdefault(
                r.partner_id,
                {"name": _partner_label(partners.get(r.partner_id)), "count": 0, "gross": _Z, "invoiced_gross": _Z, "returns_gross": _Z},
            )
            row["count"] += 1
            g = _receipt_gross(r)
            row["gross"] += g
            if (r.supplier_purchase_invoice_no or "").strip():
                row["invoiced_gross"] += g
        for r in returns:
            if r.partner_id in sd:
                sd[r.partner_id]["returns_gross"] += _receipt_gross(r)
        supplier_detail = sorted(
            (
                {
                    "name": row["name"],
                    "count": row["count"],
                    "gross": _money(row["gross"]),
                    "invoiced_gross": _money(row["invoiced_gross"]),
                    "returns_gross": _money(row["returns_gross"]),
                    "open_payable": _money(open_pay.get(pid, _Z)),
                }
                for pid, row in sd.items()
            ),
            key=lambda x: _d(x["gross"]),
            reverse=True,
        )[:15]

        # ── Açık (faturasız) mal kabuller ──
        open_receipts = sorted(
            (
                {
                    "document_no": r.document_no or str(r.id)[:8],
                    "supplier": _partner_label(partners.get(r.partner_id)),
                    "date": r.receipt_date.isoformat() if r.receipt_date else None,
                    "gross": _money(_receipt_gross(r)),
                }
                for r in uninvoiced
            ),
            key=lambda x: x["date"] or "",
            reverse=True,
        )[:25]

        # ── Açık siparişler ──
        ord_open = [o for o in orders if (o.status or "").lower() == "open"]
        opmap = dict(partners)
        miss = {o.partner_id for o in ord_open if o.partner_id} - set(opmap.keys())
        if miss:
            for p in (await self.s.execute(select(Partner).where(Partner.id.in_(miss)))).scalars().all():
                opmap[p.id] = p
        open_orders = sorted(
            (
                {
                    "document_no": o.document_no or str(o.id)[:8],
                    "supplier": _partner_label(opmap.get(o.partner_id)),
                    "date": o.order_date.isoformat() if o.order_date else None,
                    "gross": _money(_order_gross(o)),
                }
                for o in ord_open
            ),
            key=lambda x: x["date"] or "",
            reverse=True,
        )[:25]

        # ── En çok alınan malzemeler (mal kabul brütü) ──
        mat_agg: dict[Any, list[Decimal]] = {}
        for r in posted:
            for ln in r.lines:
                if not ln.material_id:
                    continue
                net = _d(ln.line_amount)
                g = net + net * _d(ln.vat_rate_percent) / Decimal("100") + net * _d(ln.additional_tax_rate_percent) / Decimal("100")
                cur = mat_agg.setdefault(ln.material_id, [_Z, _Z])
                cur[0] += _d(ln.quantity)
                cur[1] += g
        mat_names: dict[Any, str] = {}
        if mat_agg:
            for mm in (await self.s.execute(select(MaterialMaster).where(MaterialMaster.id.in_(mat_agg.keys())))).scalars().all():
                mat_names[mm.id] = mm.name or mm.material_number or "—"
        top_materials = sorted(
            ({"name": mat_names.get(mid, "—"), "qty": _money(v[0]), "gross": _money(v[1])} for mid, v in mat_agg.items()),
            key=lambda x: _d(x["gross"]),
            reverse=True,
        )[:10]

        # ── Aylık detay tablosu ──
        def mkey(d: date | None) -> tuple[int, int] | None:
            return (d.year, d.month) if d else None

        md = {m: {"receipts": _Z, "invoiced": _Z, "returns": _Z, "orders": _Z} for m in months}
        for r in posted:
            k = mkey(r.receipt_date)
            if k in md:
                g = _receipt_gross(r)
                md[k]["receipts"] += g
                if (r.supplier_purchase_invoice_no or "").strip():
                    md[k]["invoiced"] += g
        for r in returns:
            k = mkey(r.receipt_date)
            if k in md:
                md[k]["returns"] += _receipt_gross(r)
        for o in orders:
            k = mkey(o.order_date)
            if k in md and (o.status or "").lower() != "cancelled":
                md[k]["orders"] += _order_gross(o)
        _M = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"]
        monthly_detail = [
            {
                "label": _M[mm - 1],
                "receipts": _money(md[(yy, mm)]["receipts"]),
                "invoiced": _money(md[(yy, mm)]["invoiced"]),
                "returns": _money(md[(yy, mm)]["returns"]),
                "orders": _money(md[(yy, mm)]["orders"]),
            }
            for yy, mm in months
        ]

        return {
            "aging_buckets": aging_buckets,
            "supplier_detail": supplier_detail,
            "open_receipts": open_receipts,
            "open_orders": open_orders,
            "top_materials": top_materials,
            "monthly_detail": monthly_detail,
        }

    async def report(self, *, date_from: date | None) -> dict[str, Any]:
        # ── Talepler ──
        req_stmt = select(PurchaseRequisitionHeader)
        if date_from:
            req_stmt = req_stmt.where(PurchaseRequisitionHeader.request_date >= date_from)
        reqs = list((await self.s.execute(req_stmt)).scalars().all())

        # ── Siparişler ──
        ord_stmt = select(PurchaseOrderHeader).options(selectinload(PurchaseOrderHeader.lines))
        if date_from:
            ord_stmt = ord_stmt.where(PurchaseOrderHeader.order_date >= date_from)
        orders = list((await self.s.execute(ord_stmt)).scalars().all())

        # ── Mal kabuller (STANDARD) ──
        rec_stmt = (
            select(PurchaseReceiptHeader)
            .where(PurchaseReceiptHeader.kind == "STANDARD")
            .options(selectinload(PurchaseReceiptHeader.lines))
        )
        if date_from:
            rec_stmt = rec_stmt.where(PurchaseReceiptHeader.receipt_date >= date_from)
        receipts = list((await self.s.execute(rec_stmt)).scalars().all())
        posted = [r for r in receipts if (r.status or "").lower() == "posted"]

        # ── İadeler (RETURN / RETURN_INV) ──
        ret_stmt = (
            select(PurchaseReceiptHeader)
            .where(PurchaseReceiptHeader.kind.in_(["RETURN", "RETURN_INV"]))
            .options(selectinload(PurchaseReceiptHeader.lines))
        )
        if date_from:
            ret_stmt = ret_stmt.where(PurchaseReceiptHeader.receipt_date >= date_from)
        returns = list((await self.s.execute(ret_stmt)).scalars().all())

        # ── e-Fatura eşleştirme kayıtları ──
        matches = list((await self.s.execute(select(EBelgeIncomingMatch))).scalars().all())

        # ── Tedarikçi adları ──
        partner_ids = {r.partner_id for r in posted if r.partner_id}
        partners: dict[Any, Partner] = {}
        if partner_ids:
            prows = (await self.s.execute(select(Partner).where(Partner.id.in_(partner_ids)))).scalars().all()
            partners = {p.id: p for p in prows}

        def st(x: Any) -> str:
            return (x or "").lower()

        invoiced = [r for r in posted if (r.supplier_purchase_invoice_no or "").strip()]
        uninvoiced = [r for r in posted if not (r.supplier_purchase_invoice_no or "").strip()]

        order_active = [o for o in orders if st(o.status) != "cancelled"]

        # Tedarikçi kırılımı (faturalanmış + faturalanmamış MAK brütü)
        by_supplier: dict[Any, dict[str, Any]] = {}
        for r in posted:
            key = r.partner_id
            row = by_supplier.setdefault(key, {"name": _partner_label(partners.get(key)), "count": 0, "gross": _Z})
            row["count"] += 1
            row["gross"] += _receipt_gross(r)
        top_suppliers = sorted(by_supplier.values(), key=lambda x: x["gross"], reverse=True)[:8]

        # Aylık alım trendi (son 6 ay, mal kabul brütü)
        from datetime import date as _date

        today = _date.today()
        months: list[tuple[int, int]] = []
        y, m = today.year, today.month
        for _ in range(6):
            months.append((y, m))
            m -= 1
            if m == 0:
                m = 12
                y -= 1
        months.reverse()
        trend_map: dict[tuple[int, int], Decimal] = {(yy, mm): _Z for yy, mm in months}
        for r in posted:
            if r.receipt_date is None:
                continue
            key = (r.receipt_date.year, r.receipt_date.month)
            if key in trend_map:
                trend_map[key] += _receipt_gross(r)
        _MONTHS_TR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"]

        def money(d: Decimal) -> str:
            return str(d.quantize(Decimal("0.01")))

        monthly_trend = [
            {"label": _MONTHS_TR[mm - 1], "gross": money(trend_map[(yy, mm)])} for yy, mm in months
        ]

        payables = await self._payables()
        three_way = await self._three_way(invoiced, partners)
        detail = await self._detail(
            posted=posted,
            uninvoiced=uninvoiced,
            orders=orders,
            returns=returns,
            partners=partners,
            months=months,
        )

        return {
            "lifecycle": {
                "requisitions": {"count": len(reqs)},
                "orders": {
                    "count": len(orders),
                    "open": sum(1 for o in orders if st(o.status) == "open"),
                    "closed": sum(1 for o in orders if st(o.status) == "closed"),
                    "gross": money(sum((_order_gross(o) for o in order_active), _Z)),
                },
                "receipts": {"count": len(posted), "gross": money(sum((_receipt_gross(r) for r in posted), _Z))},
                "invoiced": {"count": len(invoiced), "gross": money(sum((_receipt_gross(r) for r in invoiced), _Z))},
                "returns": {"count": len(returns), "gross": money(sum((_receipt_gross(r) for r in returns), _Z))},
            },
            "open_items": {
                # Faturalanmamış mal kabul = mal girdi, tedarikçi faturası bekliyor
                "uninvoiced_receipts": {
                    "count": len(uninvoiced),
                    "gross": money(sum((_receipt_gross(r) for r in uninvoiced), _Z)),
                },
                "open_orders": sum(1 for o in orders if st(o.status) == "open"),
            },
            "einvoice_match": {
                "matched": sum(1 for m in matches if m.status == "matched"),
                "created": sum(1 for m in matches if m.status == "created"),
                "total": len(matches),
            },
            "top_suppliers": [
                {"name": s["name"], "count": s["count"], "gross": money(s["gross"])} for s in top_suppliers
            ],
            "monthly_trend": monthly_trend,
            "payables": payables,
            "three_way": three_way,
            "detail": detail,
        }
