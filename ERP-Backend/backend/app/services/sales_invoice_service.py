"""Satış faturası — irsaliye yoksa 601 burada; aksi halde yalnızca faturalama."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import delete, func, select
from sqlalchemy.orm import selectinload, aliased
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.services.material_usage_guard import assert_material_usable
from app.services.partner_usage_guard import assert_partner_usable
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.models.inventory.stock_movement import StockMovement
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_delivery_line import SalesDeliveryLine
from app.models.sales.sales_invoice_delivery_link import SalesInvoiceDeliveryLink
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_invoice_line import SalesInvoiceLine
from app.models.sales.sales_invoice_order_link import SalesInvoiceOrderLink
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.repositories.material_repository import MaterialRepository
from app.repositories.partner_repository import PartnerRepository
from app.schemas.sales import (
    SalesCreditNoteDraftCreate,
    SalesCreditNoteDraftUpsert,
    SalesInvoiceCreate,
    SalesInvoiceReturnableLine,
    SalesInvoiceStandaloneUpsert,
)
from app.schemas.stock import StockMovementCreate
from app.schemas.voucher_entry import TotalMoneyIn, VoucherEntryCreate, VoucherLineIn
from app.services.accounting_setup_service import AccountingSetupService
from app.services.sales_delivery_service import (
    _consume_reservation_for_line,
    component_qty_for_package_delivery,
)
from app.services.material_price_history_writer import record_sales_order_line_price_event
from app.services.sales_order_flow_status import order_status_from_stock_managed_lines
from app.services.stock_service import StockService
from app.services.voucher_entry_service import VoucherEntryService

# Otomatik satış faturası / iade cari fişi türleri (eski PARTNER_DEBIT/CREDIT geri uyumlu).
_SALES_INVOICE_VOUCHER_TYPES = ("CUSTOMER_SALES_INVOICE", "PARTNER_DEBIT")
_SALES_CREDIT_VOUCHER_TYPES = ("CUSTOMER_SALES_RETURN_INVOICE", "PARTNER_CREDIT")


def _package_root_has_component_children(order: SalesOrderHeader, root_id: uuid.UUID) -> bool:
    return any(
        ln.parent_line_id == root_id and ln.line_kind == "PACKAGE_COMPONENT" for ln in order.lines
    )


class SalesInvoiceService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._stock = StockService(session, tenant_id=tenant_id)
        self._mat_repo = MaterialRepository(session)
        self._partner_repo = PartnerRepository(session)

    async def _assert_partner_usable_for_sales(self, partner_id: uuid.UUID) -> None:
        """Serbest fatura için cari guard'ı: müşteri rolü + satış bloğu + aktiflik (sales_order_service ile aynı)."""
        partner = await self._partner_repo.get_by_id(partner_id)
        if not partner:
            raise ERPException(status_code=400, detail="İş ortağı bulunamadı.")
        assert_partner_usable(partner, "sales")

    @staticmethod
    def _resolved_sales_delivery_ids(data: SalesInvoiceCreate) -> list[uuid.UUID]:
        raw: list[uuid.UUID] = []
        if data.sales_delivery_ids:
            raw.extend(data.sales_delivery_ids)
        if data.sales_delivery_id is not None:
            raw.append(data.sales_delivery_id)
        seen: set[uuid.UUID] = set()
        out: list[uuid.UUID] = []
        for x in raw:
            if x not in seen:
                seen.add(x)
                out.append(x)
        return out

    async def _load_order(self, order_id: uuid.UUID) -> SalesOrderHeader | None:
        stmt = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == order_id)
            .options(selectinload(SalesOrderHeader.lines))
        )
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()

    @staticmethod
    def _accumulate_delivery_line_invoice_cap(
        order: SalesOrderHeader,
        dl: SalesDeliveryLine,
        caps: dict[uuid.UUID, Decimal],
    ) -> None:
        """İrsaliye satırı paket kökü ise tavanı bileşen sipariş satırlarına yay."""
        line_map = {ln.id: ln for ln in order.lines}
        ol = line_map.get(dl.sales_order_line_id)
        if not ol:
            return
        q = Decimal(str(dl.quantity))
        if ol.line_kind == "PACKAGE_ROOT":
            rq = Decimal(str(ol.quantity or 0))
            if rq <= 0:
                return
            comp_children = [
                comp
                for comp in order.lines
                if comp.parent_line_id == ol.id and comp.line_kind == "PACKAGE_COMPONENT"
            ]
            if not comp_children:
                caps[ol.id] = caps.get(ol.id, Decimal("0")) + q
                return
            for comp in comp_children:
                cq = Decimal(str(comp.quantity or 0))
                share = component_qty_for_package_delivery(rq, cq, q)
                caps[comp.id] = caps.get(comp.id, Decimal("0")) + share
        else:
            caps[ol.id] = caps.get(ol.id, Decimal("0")) + q

    async def _next_auto_document_no(self) -> str:
        """Belge no: 4 ile başlar, mevcut en büyük numaradan 1 artırılır."""
        stmt = select(SalesInvoiceHeader.document_no).where(
            SalesInvoiceHeader.document_no.is_not(None),
            SalesInvoiceHeader.document_no.like("4%"),
        )
        rows = (await self._session.execute(stmt)).scalars().all()
        max_no = 4_000_000_000
        for raw in rows:
            if not raw:
                continue
            val = raw.strip()
            if not val.isdigit() or not val.startswith("4"):
                continue
            n = int(val)
            if n > max_no:
                max_no = n
        return str(max_no + 1)

    @staticmethod
    def _line_amount_breakdown_for_voucher(
        *,
        quantity: Decimal,
        unit_price: Decimal | None,
        discount_percent: Decimal | None,
        discount_amount: Decimal | None,
        otv_rate: Decimal | None,
        vat_rate: Decimal | None,
    ) -> tuple[Decimal, Decimal, Decimal]:
        """Fiş satırı için (matrah, vergi toplamı, brüt toplam)."""
        gross = quantity * (unit_price or Decimal("0"))
        net = gross
        if discount_percent and discount_percent > 0:
            net -= net * (discount_percent / Decimal("100"))
        if discount_amount and discount_amount > 0:
            net -= discount_amount
        if net < 0:
            net = Decimal("0")
        otv = Decimal("0")
        if otv_rate and otv_rate > 0:
            otv = net * (otv_rate / Decimal("100"))
        vat = Decimal("0")
        if vat_rate and vat_rate > 0:
            vat = (net + otv) * (vat_rate / Decimal("100"))
        tax_total = otv + vat
        total = net + tax_total
        return net, tax_total, total

    @staticmethod
    def _line_total_for_voucher(
        *,
        quantity: Decimal,
        unit_price: Decimal | None,
        discount_percent: Decimal | None,
        discount_amount: Decimal | None,
        otv_rate: Decimal | None,
        vat_rate: Decimal | None,
    ) -> Decimal:
        _, _, total = SalesInvoiceService._line_amount_breakdown_for_voucher(
            quantity=quantity,
            unit_price=unit_price,
            discount_percent=discount_percent,
            discount_amount=discount_amount,
            otv_rate=otv_rate,
            vat_rate=vat_rate,
        )
        return total

    async def _auto_post_partner_debit_voucher(
        self,
        *,
        header: SalesInvoiceHeader,
        invoice_date: date,
        amount_local: Decimal,
        line_rows: list[VoucherLineIn],
        user_id: uuid.UUID | None,
        partner_id: uuid.UUID,
        currency_code: str,
        fx_rate: Decimal,
        order_id_for_meta: uuid.UUID | None = None,
    ) -> None:
        marker = f"AUTO_SALES_INVOICE:{header.id}"
        existing_stmt = (
            select(VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.voucher_type.in_(_SALES_INVOICE_VOUCHER_TYPES),
                VoucherEntryHeader.bank_counterparty_label.ilike(f"{marker}%"),
            )
            .limit(1)
        )
        existing = (await self._session.execute(existing_stmt)).scalar_one_or_none()
        if existing:
            return

        branch = await AccountingSetupService(self._session).get_default_branch()
        if not branch:
            raise ERPException(
                status_code=400,
                detail="Varsayılan şube bulunamadı; satış faturası cari fişi oluşturulamadı.",
            )

        ccy = (currency_code or "TRY").strip().upper()[:3]
        if len(ccy) != 3:
            ccy = "TRY"
        fx = Decimal(str(fx_rate))
        if fx <= 0:
            fx = Decimal("1")

        invoice_no = (header.document_no or "").strip() or str(header.id)[:8]
        link_stmt = (
            select(SalesInvoiceDeliveryLink.sales_delivery_id)
            .where(SalesInvoiceDeliveryLink.sales_invoice_id == header.id)
            .order_by(SalesInvoiceDeliveryLink.created_at)
        )
        link_ids = list((await self._session.execute(link_stmt)).scalars().all())
        if link_ids:
            delivery_ref = ",".join(str(x) for x in link_ids)[:500]
        else:
            delivery_ref = str(header.sales_delivery_id) if header.sales_delivery_id else ""
        oid = str(order_id_for_meta) if order_id_for_meta else "-"
        meta_text = (
            f"{marker}"
            f"|ORDER_ID:{oid}"
            f"|DELIVERY_ID:{delivery_ref}"
            f"|INVOICE_NO:{invoice_no}"
        )

        voucher_body = VoucherEntryCreate(
            branch_id=branch.id,
            voucher_type="CUSTOMER_SALES_INVOICE",
            series_code="SF",
            fiscal_year=invoice_date.year,
            document_date=invoice_date,
            total_money=TotalMoneyIn(
                currency_code=ccy,
                fx_rate=fx,
                amount_local=amount_local,
            ),
            partner_id=partner_id,
            header_text=f"Satış faturası {invoice_no}",
            bank_counterparty_label=meta_text[:255],
            lines=line_rows,
        )
        try:
            await VoucherEntryService(self._session).create_posted(voucher_body, user_id=user_id)
        except ValueError as exc:
            raise ERPException(status_code=400, detail=f"Satış faturası cari fişi oluşturulamadı: {exc}") from exc

    @staticmethod
    def _credit_note_voucher_marker(header_id: uuid.UUID) -> str:
        return f"AUTO_SALES_CREDIT_NOTE:{header_id}"

    async def _auto_post_partner_credit_voucher(
        self,
        *,
        header: SalesInvoiceHeader,
        invoice_date: date,
        amount_local: Decimal,
        line_rows: list[VoucherLineIn],
        user_id: uuid.UUID | None,
        partner_id: uuid.UUID,
        currency_code: str,
        fx_rate: Decimal,
        source_invoice_id: uuid.UUID | None = None,
    ) -> None:
        marker = self._credit_note_voucher_marker(header.id)
        existing_stmt = (
            select(VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.voucher_type.in_(_SALES_CREDIT_VOUCHER_TYPES),
                VoucherEntryHeader.bank_counterparty_label.ilike(f"{marker}%"),
            )
            .limit(1)
        )
        if (await self._session.execute(existing_stmt)).scalar_one_or_none():
            return

        branch = await AccountingSetupService(self._session).get_default_branch()
        if not branch:
            raise ERPException(
                status_code=400,
                detail="Varsayılan şube bulunamadı; satış iade cari fişi oluşturulamadı.",
            )

        ccy = (currency_code or "TRY").strip().upper()[:3]
        if len(ccy) != 3:
            ccy = "TRY"
        fx = Decimal(str(fx_rate))
        if fx <= 0:
            fx = Decimal("1")

        invoice_no = (header.document_no or "").strip() or str(header.id)[:8]
        src = str(source_invoice_id) if source_invoice_id else "-"
        meta_text = f"{marker}|SOURCE_INVOICE:{src}|CREDIT_NO:{invoice_no}"

        voucher_body = VoucherEntryCreate(
            branch_id=branch.id,
            voucher_type="CUSTOMER_SALES_RETURN_INVOICE",
            series_code="SI",
            fiscal_year=invoice_date.year,
            document_date=invoice_date,
            total_money=TotalMoneyIn(
                currency_code=ccy,
                fx_rate=fx,
                amount_local=amount_local,
            ),
            partner_id=partner_id,
            header_text=f"Satış iade faturası {invoice_no}",
            bank_counterparty_label=meta_text[:255],
            lines=line_rows,
        )
        try:
            await VoucherEntryService(self._session).create_posted(voucher_body, user_id=user_id)
        except ValueError as exc:
            raise ERPException(status_code=400, detail=f"Satış iade cari fişi oluşturulamadı: {exc}") from exc

    async def _already_returned_qty_by_source_line(self, source_invoice_id: uuid.UUID) -> dict[uuid.UUID, Decimal]:
        stmt = (
            select(SalesInvoiceLine.source_invoice_line_id, func.sum(SalesInvoiceLine.quantity))
            .join(SalesInvoiceHeader, SalesInvoiceLine.header_id == SalesInvoiceHeader.id)
            .where(
                SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
                SalesInvoiceHeader.status == "POSTED",
                SalesInvoiceHeader.source_invoice_id == source_invoice_id,
                SalesInvoiceLine.source_invoice_line_id.is_not(None),
            )
            .group_by(SalesInvoiceLine.source_invoice_line_id)
        )
        rows = (await self._session.execute(stmt)).all()
        out: dict[uuid.UUID, Decimal] = {}
        for rid, qty in rows:
            if rid is None:
                continue
            out[rid] = Decimal(str(qty or 0))
        return out

    async def _allocated_return_qty_by_source_line(
        self,
        source_invoice_id: uuid.UUID,
        *,
        exclude_credit_header_id: uuid.UUID | None = None,
    ) -> dict[uuid.UUID, Decimal]:
        """POSTED + DRAFT iade faturalarında kaynak satıra bağlı miktar (çift taslak kaçağını önler)."""
        stmt = (
            select(SalesInvoiceLine.source_invoice_line_id, func.sum(SalesInvoiceLine.quantity))
            .join(SalesInvoiceHeader, SalesInvoiceLine.header_id == SalesInvoiceHeader.id)
            .where(
                SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
                SalesInvoiceHeader.status.in_(("DRAFT", "POSTING", "POSTED")),
                SalesInvoiceHeader.source_invoice_id == source_invoice_id,
                SalesInvoiceLine.source_invoice_line_id.is_not(None),
            )
            .group_by(SalesInvoiceLine.source_invoice_line_id)
        )
        if exclude_credit_header_id is not None:
            stmt = stmt.where(SalesInvoiceHeader.id != exclude_credit_header_id)
        rows = (await self._session.execute(stmt)).all()
        out: dict[uuid.UUID, Decimal] = {}
        for rid, qty in rows:
            if rid is None:
                continue
            out[rid] = Decimal(str(qty or 0))
        return out

    async def _allocated_return_qty_for_source_line_ids_bulk(
        self,
        source_line_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, Decimal]:
        """Birden fazla kaynak satır: draft/posting/posted iade faturalarında ayrılan miktar."""
        if not source_line_ids:
            return {}
        SrcLine = aliased(SalesInvoiceLine)
        CnLine = aliased(SalesInvoiceLine)
        CnHeader = aliased(SalesInvoiceHeader)
        stmt = (
            select(SrcLine.id, func.sum(CnLine.quantity))
            .select_from(SrcLine)
            .join(CnLine, CnLine.source_invoice_line_id == SrcLine.id)
            .join(CnHeader, CnLine.header_id == CnHeader.id)
            .where(
                SrcLine.id.in_(source_line_ids),
                CnHeader.invoice_kind == "CREDIT_NOTE",
                CnHeader.status.in_(("DRAFT", "POSTING", "POSTED")),
                CnHeader.source_invoice_id == SrcLine.header_id,
            )
            .group_by(SrcLine.id)
        )
        rows = (await self._session.execute(stmt)).all()
        return {rid: Decimal(str(qty or 0)) for rid, qty in rows if rid is not None}

    async def credited_qty_by_return_order_for_source_invoice(
        self,
        *,
        return_order_id: uuid.UUID,
        source_invoice_id: uuid.UUID,
        exclude_credit_header_id: uuid.UUID | None = None,
    ) -> dict[uuid.UUID, Decimal]:
        """Bu iade siparişine bağlı (sales_order_id) iade faturalarında kaynak satır başına miktar (DRAFT+POSTED)."""
        stmt = (
            select(SalesInvoiceLine.source_invoice_line_id, func.sum(SalesInvoiceLine.quantity))
            .join(SalesInvoiceHeader, SalesInvoiceLine.header_id == SalesInvoiceHeader.id)
            .where(
                SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
                SalesInvoiceHeader.status.in_(("DRAFT", "POSTING", "POSTED")),
                SalesInvoiceHeader.sales_order_id == return_order_id,
                SalesInvoiceHeader.source_invoice_id == source_invoice_id,
                SalesInvoiceLine.source_invoice_line_id.is_not(None),
            )
            .group_by(SalesInvoiceLine.source_invoice_line_id)
        )
        if exclude_credit_header_id is not None:
            stmt = stmt.where(SalesInvoiceHeader.id != exclude_credit_header_id)
        rows = (await self._session.execute(stmt)).all()
        out: dict[uuid.UUID, Decimal] = {}
        for rid, qty in rows:
            if rid is None:
                continue
            out[rid] = Decimal(str(qty or 0))
        return out

    async def source_invoice_line_return_caps(
        self,
        source_invoice_id: uuid.UUID,
        *,
        exclude_credit_header_id: uuid.UUID | None = None,
    ) -> dict[uuid.UUID, tuple[Decimal, Decimal, Decimal]]:
        """Kaynak fatura satırı id -> (fatura miktarı, POSTED iade toplamı, kalan iade tavanı)."""
        posted = await self._already_returned_qty_by_source_line(source_invoice_id)
        allocated = await self._allocated_return_qty_by_source_line(
            source_invoice_id,
            exclude_credit_header_id=exclude_credit_header_id,
        )
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == source_invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            return {}
        out: dict[uuid.UUID, tuple[Decimal, Decimal, Decimal]] = {}
        for ln in inv.lines:
            if ln.material_id is None:
                continue
            inv_q = Decimal(str(ln.quantity or 0))
            done_posted = posted.get(ln.id, Decimal("0"))
            blocked = allocated.get(ln.id, Decimal("0"))
            max_r = inv_q - blocked
            if max_r < 0:
                max_r = Decimal("0")
            out[ln.id] = (inv_q, done_posted, max_r)
        return out

    async def get_returnable_lines(self, invoice_id: uuid.UUID) -> list[SalesInvoiceReturnableLine]:
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if (inv.status or "").strip().upper() != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı faturalardan iade satırları listelenir.")
        if (inv.invoice_kind or "STANDARD").strip().upper() != "STANDARD":
            raise ERPException(status_code=400, detail="Kaynak belge normal satış faturası olmalıdır.")

        order_line_by_id: dict[uuid.UUID, SalesOrderLine] = {}
        if inv.sales_order_id is not None:
            ol_stmt = select(SalesOrderLine).where(SalesOrderLine.header_id == inv.sales_order_id)
            order_lines = (await self._session.execute(ol_stmt)).scalars().all()
            order_line_by_id = {ol.id: ol for ol in order_lines}

        posted = await self._already_returned_qty_by_source_line(inv.id)
        allocated = await self._allocated_return_qty_by_source_line(inv.id)
        lines = sorted(inv.lines, key=lambda x: (x.line_no, x.created_at))
        out: list[SalesInvoiceReturnableLine] = []
        for ln in lines:
            inv_q = Decimal(str(ln.quantity or 0))
            done_posted = posted.get(ln.id, Decimal("0"))
            blocked = allocated.get(ln.id, Decimal("0"))
            max_r = inv_q - blocked
            if max_r < 0:
                max_r = Decimal("0")
            order_line = order_line_by_id.get(ln.sales_order_line_id) if ln.sales_order_line_id else None
            parent_line = (
                order_line_by_id.get(order_line.parent_line_id)
                if order_line is not None and order_line.parent_line_id is not None
                else None
            )
            out.append(
                SalesInvoiceReturnableLine(
                    source_invoice_line_id=ln.id,
                    sales_order_line_id=ln.sales_order_line_id,
                    parent_sales_order_line_id=parent_line.id if parent_line is not None else None,
                    line_kind=order_line.line_kind if order_line is not None else "NORMAL",
                    parent_material_id=parent_line.material_id if parent_line is not None else None,
                    parent_material_number_snapshot=(
                        parent_line.material_number_snapshot if parent_line is not None else None
                    ),
                    parent_material_name_snapshot=(
                        parent_line.material_name_snapshot if parent_line is not None else None
                    ),
                    parent_unit_of_measure_id=parent_line.unit_of_measure_id if parent_line is not None else None,
                    parent_order_quantity=(
                        Decimal(str(parent_line.quantity or 0)) if parent_line is not None else None
                    ),
                    component_order_quantity=(
                        Decimal(str(order_line.quantity or 0)) if order_line is not None else None
                    ),
                    material_id=ln.material_id,
                    material_number_snapshot=ln.material_number_snapshot,
                    material_name_snapshot=ln.material_name_snapshot,
                    unit_of_measure_id=ln.unit_of_measure_id,
                    invoice_quantity=inv_q,
                    already_returned=done_posted,
                    max_returnable=max_r,
                    unit_price=ln.unit_price,
                    line_discount_percent=ln.line_discount_percent,
                    line_discount_amount=ln.line_discount_amount,
                    vat_rate=ln.vat_rate,
                    otv_rate=ln.otv_rate,
                ),
            )
        return out

    async def return_coverage_for_standard_posted_ids(
        self,
        invoice_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, str]:
        """POSTED STANDARD faturalar için iade kapsamı: NONE | PARTIAL | FULL."""
        if not invoice_ids:
            return {}
        stmt_lines = select(SalesInvoiceLine.id, SalesInvoiceLine.header_id, SalesInvoiceLine.quantity).where(
            SalesInvoiceLine.header_id.in_(invoice_ids),
            SalesInvoiceLine.material_id.isnot(None),
        )
        line_rows = (await self._session.execute(stmt_lines)).all()
        by_inv: dict[uuid.UUID, list[tuple[uuid.UUID, Decimal]]] = {}
        for lid, hid, qty in line_rows:
            by_inv.setdefault(hid, []).append((lid, Decimal(str(qty or 0))))
        all_line_ids = [p[0] for lst in by_inv.values() for p in lst]
        returned_map: dict[uuid.UUID, Decimal] = {}
        if all_line_ids:
            CnLine = aliased(SalesInvoiceLine)
            CnHeader = aliased(SalesInvoiceHeader)
            SrcLine = aliased(SalesInvoiceLine)
            stmt_ret = (
                select(CnLine.source_invoice_line_id, func.sum(CnLine.quantity))
                .join(CnHeader, CnLine.header_id == CnHeader.id)
                .join(SrcLine, SrcLine.id == CnLine.source_invoice_line_id)
                .where(
                    CnHeader.invoice_kind == "CREDIT_NOTE",
                    CnHeader.status.in_(("DRAFT", "POSTING", "POSTED")),
                    CnHeader.source_invoice_id == SrcLine.header_id,
                    CnLine.source_invoice_line_id.in_(all_line_ids),
                )
                .group_by(CnLine.source_invoice_line_id)
            )
            for sid, sq in (await self._session.execute(stmt_ret)).all():
                if sid is not None:
                    returned_map[sid] = Decimal(str(sq or 0))
        eps = Decimal("0.0001")
        out: dict[uuid.UUID, str] = {}
        for inv_id in invoice_ids:
            lines = by_inv.get(inv_id, [])
            if not lines:
                out[inv_id] = "NONE"
                continue
            any_pos = False
            all_full = True
            for line_id, inv_q in lines:
                if inv_q <= 0:
                    continue
                done = returned_map.get(line_id, Decimal("0"))
                if done > eps:
                    any_pos = True
                if done + eps < inv_q:
                    all_full = False
            if not any_pos:
                out[inv_id] = "NONE"
            elif all_full:
                out[inv_id] = "FULL"
            else:
                out[inv_id] = "PARTIAL"
        return out

    async def returnable_amount_local_for_standard_posted_ids(
        self,
        invoice_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, Decimal]:
        """POSTED STANDARD için satır bazlı kalan iade tutarı (KDV dahil, belge para birimi)."""
        if not invoice_ids:
            return {}
        stmt = (
            select(SalesInvoiceHeader)
            .where(
                SalesInvoiceHeader.id.in_(invoice_ids),
                SalesInvoiceHeader.status == "POSTED",
                SalesInvoiceHeader.invoice_kind == "STANDARD",
            )
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        invs = list((await self._session.execute(stmt)).scalars().unique().all())
        sl_ids: list[uuid.UUID] = []
        for inv in invs:
            for ln in inv.lines:
                if ln.material_id is not None:
                    sl_ids.append(ln.id)
        alloc = await self._allocated_return_qty_for_source_line_ids_bulk(sl_ids)
        eps = Decimal("0.0001")
        out: dict[uuid.UUID, Decimal] = {}
        for inv in invs:
            amt = Decimal("0")
            lines_sorted = sorted(inv.lines, key=lambda x: (x.line_no, x.created_at))
            for ln in lines_sorted:
                if ln.material_id is None:
                    continue
                inv_q = Decimal(str(ln.quantity or 0))
                blocked = alloc.get(ln.id, Decimal("0"))
                max_r = inv_q - blocked
                if max_r <= eps:
                    continue
                amt += self._line_total_for_voucher(
                    quantity=max_r,
                    unit_price=ln.unit_price,
                    discount_percent=ln.line_discount_percent,
                    discount_amount=ln.line_discount_amount,
                    otv_rate=ln.otv_rate,
                    vat_rate=ln.vat_rate,
                )
            out[inv.id] = amt.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        for uid in invoice_ids:
            out.setdefault(uid, Decimal("0"))
        return out

    def _validate_credit_lines_against_source(
        self,
        src: SalesInvoiceHeader,
        items: list,
        *,
        allocated_map: dict[uuid.UUID, Decimal],
    ) -> None:
        line_by_id = {ln.id: ln for ln in src.lines}
        by_src: dict[uuid.UUID, Decimal] = {}
        for item in items:
            sid = getattr(item, "source_invoice_line_id", None)
            if sid is None:
                continue
            q = Decimal(str(getattr(item, "quantity", 0) or 0))
            by_src[sid] = by_src.get(sid, Decimal("0")) + q
        for sid, qsum in by_src.items():
            sl = line_by_id.get(sid)
            if not sl:
                raise ERPException(status_code=400, detail="Geçersiz kaynak fatura satırı.")
            inv_q = Decimal(str(sl.quantity or 0))
            blocked = allocated_map.get(sl.id, Decimal("0"))
            max_r = inv_q - blocked
            if qsum > max_r:
                mat = (
                    str(getattr(sl, "material_number_snapshot", None) or "").strip()
                    or str(getattr(sl, "material_name_snapshot", None) or "").strip()
                )
                hint = f" ({mat})" if mat else ""
                raise ERPException(
                    status_code=400,
                    detail=(
                        f"İade miktarı üst sınırı aşıyor (kaynak fatura satır {sl.line_no}{hint}: en fazla {max_r})."
                    ),
                )

    @staticmethod
    def _return_order_open_qty_by_source_line(return_order: SalesOrderHeader) -> dict[uuid.UUID, Decimal]:
        """İade siparişi satırlarından kaynak fatura satırı id -> teslimat/sipariş bakiyesi (faturalanan iade düşülür)."""
        policy_req = (getattr(return_order, "delivery_note_policy", None) or "").strip().upper() == "REQUIRED"
        out: dict[uuid.UUID, Decimal] = {}
        for ln in return_order.lines:
            if ln.source_invoice_line_id is None:
                continue
            # RETURN paket yapısında kaynak fatura satırı bileşenlerde (PACKAGE_COMPONENT); NORMAL ile aynı akış tavanı.
            if (ln.line_kind or "") not in ("NORMAL", "PACKAGE_COMPONENT"):
                continue
            sid = ln.source_invoice_line_id
            invoiced = Decimal(str(ln.invoiced_quantity or 0))
            if policy_req:
                flow = Decimal(str(ln.delivered_quantity or 0)) - invoiced
            else:
                flow = Decimal(str(ln.quantity or 0)) - invoiced
            add = flow if flow > 0 else Decimal("0")
            out[sid] = out.get(sid, Decimal("0")) + add
        return out

    async def _validate_credit_lines_for_return_order(
        self,
        src: SalesInvoiceHeader,
        items: list,
        return_order: SalesOrderHeader,
        *,
        exclude_credit_header_id: uuid.UUID | None = None,
    ) -> None:
        """İade siparişi akışı: finans tavanı (diğer belgelerin tüketimi) + RO teslimat açığı; RO taslakları çift sayılmaz."""
        g = await self._allocated_return_qty_by_source_line(
            src.id,
            exclude_credit_header_id=exclude_credit_header_id,
        )
        r = await self.credited_qty_by_return_order_for_source_invoice(
            return_order_id=return_order.id,
            source_invoice_id=src.id,
            exclude_credit_header_id=exclude_credit_header_id,
        )
        ro_open = self._return_order_open_qty_by_source_line(return_order)
        line_by_id = {ln.id: ln for ln in src.lines}
        by_src: dict[uuid.UUID, Decimal] = {}
        for item in items:
            sid = getattr(item, "source_invoice_line_id", None)
            if sid is None:
                continue
            q = Decimal(str(getattr(item, "quantity", 0) or 0))
            by_src[sid] = by_src.get(sid, Decimal("0")) + q
        eps = Decimal("0.0000001")
        for sid, qsum in by_src.items():
            sl = line_by_id.get(sid)
            if not sl:
                raise ERPException(status_code=400, detail="Geçersiz kaynak fatura satırı.")
            inv_q = Decimal(str(sl.quantity or 0))
            gqty = g.get(sid, Decimal("0"))
            rqty = r.get(sid, Decimal("0"))
            max_finance = inv_q - gqty + rqty
            if max_finance < 0:
                max_finance = Decimal("0")
            max_ro = ro_open.get(sid, Decimal("0"))
            ceiling = min(max_finance, max_ro)
            if qsum <= ceiling + eps:
                continue
            mat = (
                str(getattr(sl, "material_number_snapshot", None) or "").strip()
                or str(getattr(sl, "material_name_snapshot", None) or "").strip()
            )
            hint = f" ({mat})" if mat else ""
            raise ERPException(
                status_code=400,
                detail=(
                    f"İade miktarı üst sınırı aşıyor (kaynak fatura satır {sl.line_no}{hint}: en fazla {ceiling}). "
                    f"Kaynak fatura kalanı {max_finance}, iade siparişi teslimat açığı {max_ro}."
                ),
            )

    def _apply_credit_note_lines_to_session(
        self,
        header: SalesInvoiceHeader,
        src: SalesInvoiceHeader,
        items: list,
    ) -> None:
        line_by_id = {ln.id: ln for ln in src.lines}
        sorted_items = sorted(items, key=lambda x: line_by_id[x.source_invoice_line_id].line_no)
        for idx, item in enumerate(sorted_items, start=1):
            sl = line_by_id[item.source_invoice_line_id]
            self._session.add(
                SalesInvoiceLine(
                    header_id=header.id,
                    line_no=idx,
                    sales_order_line_id=sl.sales_order_line_id,
                    source_invoice_line_id=sl.id,
                    material_id=sl.material_id,
                    material_number_snapshot=sl.material_number_snapshot,
                    material_name_snapshot=sl.material_name_snapshot,
                    material_type_snapshot=sl.material_type_snapshot,
                    unit_of_measure_id=sl.unit_of_measure_id,
                    quantity=item.quantity,
                    unit_price=sl.unit_price,
                    line_discount_percent=sl.line_discount_percent,
                    line_discount_amount=sl.line_discount_amount,
                    vat_rate=sl.vat_rate,
                    otv_rate=sl.otv_rate,
                    otv_tax_type_code=sl.otv_tax_type_code,
                    withholding_tax_code=sl.withholding_tax_code,
                    description_snapshot=sl.description_snapshot,
                ),
            )

    async def create_credit_note_draft(
        self,
        data: SalesCreditNoteDraftCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir iade satırı seçin.")
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == data.source_invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        src = (await self._session.execute(stmt)).scalar_one_or_none()
        if not src:
            raise ERPException(status_code=404, detail="Kaynak fatura bulunamadı.")
        if (src.status or "").strip().upper() != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı faturalardan iade başlatılabilir.")
        if (src.invoice_kind or "STANDARD").strip().upper() != "STANDARD":
            raise ERPException(status_code=400, detail="Kaynak belge normal satış faturası olmalıdır.")

        sales_order_for_header = src.sales_order_id
        if data.return_order_id is not None:
            ro_stmt = (
                select(SalesOrderHeader)
                .where(SalesOrderHeader.id == data.return_order_id)
                .options(selectinload(SalesOrderHeader.lines))
            )
            ro = (await self._session.execute(ro_stmt)).scalar_one_or_none()
            if not ro:
                raise ERPException(status_code=404, detail="İade siparişi bulunamadı.")
            if (ro.order_kind or "").strip().upper() != "RETURN":
                raise ERPException(status_code=400, detail="Belge bir iade siparişi değil.")
            if ro.source_invoice_id != src.id:
                raise ERPException(status_code=400, detail="İade siparişi bu kaynak faturaya ait değil.")
            await self._validate_credit_lines_for_return_order(
                src,
                data.lines,
                ro,
                exclude_credit_header_id=None,
            )
            sales_order_for_header = ro.id
        else:
            allocated = await self._allocated_return_qty_by_source_line(src.id)
            self._validate_credit_lines_against_source(src, data.lines, allocated_map=allocated)

        document_no = (data.document_no or "").strip()
        if not document_no:
            document_no = await self._next_auto_document_no()

        header = SalesInvoiceHeader(
            sales_order_id=sales_order_for_header,
            partner_id=src.partner_id,
            currency_code=(src.currency_code or "TRY").strip().upper()[:3],
            exchange_rate=src.exchange_rate,
            exchange_rate_date=src.exchange_rate_date,
            due_date=src.due_date,
            sales_delivery_id=None,
            invoice_date=data.invoice_date,
            document_no=document_no,
            status="DRAFT",
            invoice_kind="CREDIT_NOTE",
            source_invoice_id=src.id,
            return_reason=data.return_reason.strip() if data.return_reason else None,
            note=data.note.strip() if data.note else None,
            ship_to_address_snapshot=src.ship_to_address_snapshot,
            billing_address_snapshot=src.billing_address_snapshot,
            warehouse_id=src.warehouse_id,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()
        self._apply_credit_note_lines_to_session(header, src, data.lines)
        await self._session.flush()
        await self._session.refresh(header)
        return header

    async def update_credit_note_draft(
        self,
        invoice_id: uuid.UUID,
        data: SalesCreditNoteDraftUpsert,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        _ = user_id
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir iade satırı girin.")
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            raise ERPException(status_code=404, detail="İade faturası bulunamadı.")
        if (inv.invoice_kind or "").strip().upper() != "CREDIT_NOTE":
            raise ERPException(status_code=400, detail="Belge bir iade faturası değil.")
        if (inv.status or "").strip().upper() != "DRAFT":
            raise ERPException(status_code=400, detail="Yalnızca taslak iade faturaları güncellenir.")
        if inv.source_invoice_id is None:
            raise ERPException(status_code=400, detail="Kaynak fatura bağlantısı eksik.")

        src_stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == inv.source_invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        src = (await self._session.execute(src_stmt)).scalar_one_or_none()
        if not src:
            raise ERPException(status_code=400, detail="Kaynak fatura bulunamadı.")

        linked_ro = await self._load_order(inv.sales_order_id) if inv.sales_order_id else None
        if linked_ro and (linked_ro.order_kind or "").strip().upper() == "RETURN":
            if linked_ro.source_invoice_id != src.id:
                raise ERPException(status_code=400, detail="İade siparişi bu kaynak faturaya ait değil.")
            await self._validate_credit_lines_for_return_order(
                src,
                data.lines,
                linked_ro,
                exclude_credit_header_id=inv.id,
            )
        else:
            allocated = await self._allocated_return_qty_by_source_line(
                src.id,
                exclude_credit_header_id=inv.id,
            )
            self._validate_credit_lines_against_source(src, data.lines, allocated_map=allocated)

        if data.invoice_date is not None:
            inv.invoice_date = data.invoice_date
        if data.document_no is not None:
            doc = data.document_no.strip()
            if doc:
                inv.document_no = doc
        if data.note is not None:
            inv.note = data.note.strip() if data.note else None
        if data.return_reason is not None:
            inv.return_reason = data.return_reason.strip() if data.return_reason else None

        for old in list(inv.lines):
            await self._session.delete(old)
        await self._session.flush()
        self._apply_credit_note_lines_to_session(inv, src, data.lines)
        await self._session.flush()
        await self._session.refresh(inv)
        return inv

    async def post_credit_note(
        self,
        invoice_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            raise ERPException(status_code=404, detail="İade faturası bulunamadı.")
        if (inv.invoice_kind or "").strip().upper() != "CREDIT_NOTE":
            raise ERPException(status_code=400, detail="Belge bir iade faturası değil.")
        if (inv.status or "").strip().upper() != "DRAFT":
            raise ERPException(status_code=400, detail="Yalnızca taslak iade faturaları onaylanır.")
        if inv.source_invoice_id is None or not inv.lines:
            raise ERPException(status_code=400, detail="İade faturası satırları veya kaynağı eksik.")

        src_stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == inv.source_invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        src = (await self._session.execute(src_stmt)).scalar_one_or_none()
        if not src or (src.status or "").strip().upper() != "POSTED":
            raise ERPException(status_code=400, detail="Kaynak fatura kayıtlı değil veya bulunamadı.")

        credit_line_inputs = [ln for ln in inv.lines if ln.source_invoice_line_id is not None]
        linked_order = await self._load_order(inv.sales_order_id) if inv.sales_order_id else None
        if linked_order and (linked_order.order_kind or "").strip().upper() == "RETURN":
            if linked_order.source_invoice_id != src.id:
                raise ERPException(status_code=400, detail="İade siparişi bu kaynak faturaya ait değil.")
            await self._validate_credit_lines_for_return_order(
                src,
                credit_line_inputs,
                linked_order,
                exclude_credit_header_id=inv.id,
            )
        else:
            allocated = await self._allocated_return_qty_by_source_line(
                src.id,
                exclude_credit_header_id=inv.id,
            )
            self._validate_credit_lines_against_source(src, credit_line_inputs, allocated_map=allocated)

        lines_sorted = sorted(inv.lines, key=lambda x: (x.line_no, x.created_at))
        line_map = {ln.id: ln for ln in src.lines}

        orig_order = await self._load_order(src.sales_order_id) if src.sales_order_id else None

        inv.status = "POSTING"
        await self._session.flush()

        voucher_total = Decimal("0")
        voucher_line_rows: list[VoucherLineIn] = []
        credit_no = (inv.document_no or "").strip() or str(inv.id)[:8]
        # İade onayında miktar tavanı kaynak fatura doğrulamasından gelir.
        for il in lines_sorted:
            if il.source_invoice_line_id is None:
                raise ERPException(status_code=400, detail="İade satırında kaynak fatura satırı eksik.")
            src_ln = line_map.get(il.source_invoice_line_id)
            if not src_ln:
                raise ERPException(status_code=400, detail="Kaynak fatura satırı bulunamadı.")

            if il.material_id is None or il.unit_of_measure_id is None:
                raise ERPException(status_code=400, detail="İade satırında malzeme veya birim eksik.")
            if il.unit_price is None:
                raise ERPException(status_code=400, detail="İade satırında birim fiyatı eksik.")

            line_net, line_tax, line_total = self._line_amount_breakdown_for_voucher(
                quantity=il.quantity,
                unit_price=il.unit_price,
                discount_percent=il.line_discount_percent,
                discount_amount=il.line_discount_amount,
                otv_rate=il.otv_rate,
                vat_rate=il.vat_rate,
            )
            voucher_total += line_total
            material_code = (il.material_number_snapshot or "").strip() or str(il.material_id)[:8]
            material_name = (il.material_name_snapshot or "").strip() or "Malzeme"
            if line_net > Decimal("0"):
                voucher_line_rows.append(
                    VoucherLineIn(
                        line_no=len(voucher_line_rows) + 1,
                        description=(
                            f"İade | Malzeme matrah: {material_code} - {material_name} | "
                            f"Miktar: {il.quantity} | İade faturası: {credit_no}"
                        )[:500],
                        vat_rate=None,
                        amount_local=line_net.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                        maturity_date=inv.due_date,
                    ),
                )
            if line_tax > Decimal("0"):
                voucher_line_rows.append(
                    VoucherLineIn(
                        line_no=len(voucher_line_rows) + 1,
                        description=(
                            f"İade | Vergi (KDV/OTV): {material_code} - {material_name} | "
                            f"Miktar: {il.quantity} | İade faturası: {credit_no}"
                        )[:500],
                        vat_rate=None,
                        amount_local=line_tax.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                        maturity_date=inv.due_date,
                    ),
                )

        line_map_order = {ln.id: ln for ln in orig_order.lines} if orig_order else {}
        linked_is_return_order = (
            linked_order is not None and (linked_order.order_kind or "").strip().upper() == "RETURN"
        )
        post_stock_here = (
            not linked_is_return_order
            or (
                (orig_order.delivery_note_policy or "").strip().upper() == "NOT_USED"
                if orig_order
                else False
            )
        )
        wh_id = (
            (getattr(orig_order, "warehouse_id", None) if orig_order is not None else None)
            or inv.warehouse_id
            or await self._stock.get_default_warehouse_id()
        )

        for il in lines_sorted:
            src_ln = line_map[il.source_invoice_line_id]
            oid = src_ln.sales_order_line_id
            qret = Decimal(str(il.quantity or 0))
            stock_material_id = il.material_id
            stock_uom_id = il.unit_of_measure_id
            restore_order_line_id: uuid.UUID | None = None
            if oid is not None and orig_order is not None:
                ol = line_map_order.get(oid)
                if ol:
                    prev = Decimal(str(ol.invoiced_quantity or Decimal("0")))
                    next_qty = prev - qret
                    ol.invoiced_quantity = next_qty if next_qty > 0 else Decimal("0")
                    stock_material_id = ol.material_id
                    stock_uom_id = getattr(ol, "unit_of_measure_id", None) or il.unit_of_measure_id
                    restore_order_line_id = ol.id
            mat = await self._mat_repo.get_by_id(stock_material_id) if stock_material_id is not None else None
            if post_stock_here and mat and mat.stock_management_enabled and stock_material_id and stock_uom_id:
                if restore_order_line_id is not None:
                    await self._restore_reservation_for_invoice_line(order_line_id=restore_order_line_id, restore_qty=qret)
                await self._stock.post_sales_credit_note_603(
                    material_id=stock_material_id,
                    quantity=qret,
                    unit_of_measure_id=stock_uom_id,
                    warehouse_id=wh_id,
                    reference_id=inv.id,
                    user_id=user_id,
                )

        inv.status = "POSTED"
        voucher_total = voucher_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        ccy = (inv.currency_code or "TRY").strip().upper()[:3]
        if len(ccy) != 3:
            ccy = "TRY"
        if ccy == "TRY":
            post_fx = Decimal("1")
        else:
            raw_fx = inv.exchange_rate if inv.exchange_rate is not None else Decimal("1")
            post_fx = Decimal(str(raw_fx))
            if post_fx <= 0:
                post_fx = Decimal("1")
        if voucher_total > Decimal("0"):
            await self._auto_post_partner_credit_voucher(
                header=inv,
                invoice_date=inv.invoice_date,
                amount_local=voucher_total,
                line_rows=voucher_line_rows,
                user_id=user_id,
                partner_id=inv.partner_id,
                currency_code=ccy,
                fx_rate=post_fx,
                source_invoice_id=src.id,
            )

        if orig_order is not None:
            await self._recalculate_order_status_after_invoice_change(orig_order)
        if linked_order is not None and linked_order is not orig_order:
            await self._recalculate_order_status_after_invoice_change(linked_order)

        await self._session.flush()
        await self._session.refresh(inv)
        return inv

    async def _recalculate_order_status_after_invoice_change(self, order: SalesOrderHeader) -> None:
        stock_lines: list = []
        for ln in order.lines:
            if ln.line_kind == "NORMAL" or ln.line_kind == "PACKAGE_COMPONENT":
                pass
            elif ln.line_kind == "PACKAGE_ROOT" and not _package_root_has_component_children(order, ln.id):
                pass
            else:
                continue
            m = await self._mat_repo.get_by_id(ln.material_id)
            if m and m.stock_management_enabled:
                stock_lines.append(ln)

        if (order.delivery_note_policy or "").strip().upper() == "REQUIRED":
            if stock_lines:
                order.status = order_status_from_stock_managed_lines(stock_lines)
            else:
                alt = [
                    ln
                    for ln in order.lines
                    if ln.line_kind in ("NORMAL", "PACKAGE_COMPONENT")
                    or (ln.line_kind == "PACKAGE_ROOT" and not _package_root_has_component_children(order, ln.id))
                ]
                order.status = order_status_from_stock_managed_lines(alt) if alt else "CONFIRMED"
        else:
            has_invoiced = any(Decimal(str(ln.invoiced_quantity or Decimal("0"))) > 0 for ln in stock_lines)
            if has_invoiced:
                order.status = "PARTIALLY_INVOICED"
                if stock_lines and all(
                    Decimal(str(ln.invoiced_quantity or Decimal("0"))) >= Decimal(str(ln.quantity or Decimal("0")))
                    for ln in stock_lines
                ):
                    order.status = "INVOICED"
            else:
                order.status = "CONFIRMED"

    async def create_and_post(
        self,
        data: SalesInvoiceCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir fatura satırı girin.")

        order_id_list = list(dict.fromkeys([data.sales_order_id, *(data.sales_order_ids or [])]))
        orders: list[SalesOrderHeader] = []
        for oid in order_id_list:
            o = await self._load_order(oid)
            if not o:
                raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
            orders.append(o)
        primary = orders[0]
        multi = len(orders) > 1

        for o in orders:
            if (o.order_kind or "").strip().upper() == "RETURN":
                raise ERPException(
                    status_code=400,
                    detail="İade siparişi için standart satış faturası kesilemez; iade faturası (alacak) kullanın.",
                )
            if o.status in ("DRAFT", "CANCELLED"):
                raise ERPException(status_code=400, detail="Sipariş fatura için uygun durumda değil.")

        if multi:
            prim_ccy = (primary.currency_code or "TRY").strip().upper()[:3]
            for o in orders:
                if o.partner_id != primary.partner_id:
                    raise ERPException(
                        status_code=400,
                        detail="Çoklu sipariş faturalaması: tüm siparişler aynı müşteriye ait olmalıdır.",
                    )
                if (o.currency_code or "TRY").strip().upper()[:3] != prim_ccy:
                    raise ERPException(
                        status_code=400,
                        detail="Çoklu sipariş faturalaması: tüm siparişlerin para birimi aynı olmalıdır.",
                    )
                if Decimal(str(o.exchange_rate or 0)) != Decimal(str(primary.exchange_rate or 0)):
                    raise ERPException(
                        status_code=400,
                        detail="Çoklu sipariş faturalaması: tüm siparişlerin döviz kuru aynı olmalıdır.",
                    )
                if (o.delivery_note_policy or "").strip().upper() == "REQUIRED":
                    raise ERPException(
                        status_code=400,
                        detail="Çoklu sipariş faturalaması teslimat (irsaliye) zorunlu siparişler için kullanılamaz.",
                    )
            if len({o.warehouse_id for o in orders}) > 1:
                raise ERPException(
                    status_code=400,
                    detail="Çoklu sipariş faturalaması: tüm siparişlerin stok çıkış deposu aynı olmalıdır.",
                )

        order_wh = primary.warehouse_id or await self._stock.get_default_warehouse_id()
        wh_id = data.warehouse_id or order_wh
        for o in orders:
            if o.warehouse_id is not None and data.warehouse_id is not None and data.warehouse_id != o.warehouse_id:
                raise ERPException(
                    status_code=400,
                    detail="Fatura stok çıkışı deposu, siparişte seçilen depo ile aynı olmalıdır.",
                )
        post_stock_here_by_order = {
            o.id: (o.delivery_note_policy or "").strip().upper() == "NOT_USED" for o in orders
        }
        order_by_line_id: dict[uuid.UUID, SalesOrderHeader] = {}
        for o in orders:
            for ln in o.lines:
                order_by_line_id[ln.id] = o

        delivery_id_list = self._resolved_sales_delivery_ids(data)
        if delivery_id_list and multi:
            raise ERPException(
                status_code=400,
                detail="Çoklu sipariş faturalamasında teslimat (irsaliye) bağlantısı kullanılamaz.",
            )
        deliveries: list[SalesDeliveryHeader] = []
        qty_cap_by_order_line: dict[uuid.UUID, Decimal] = {}
        line_delivery_label = "Yok"
        if delivery_id_list:
            if post_stock_here_by_order.get(primary.id):
                raise ERPException(status_code=400, detail="İrsaliyesiz siparişte teslimat bağlantısı kullanılamaz.")
            d_stmt = (
                select(SalesDeliveryHeader)
                .where(SalesDeliveryHeader.id.in_(delivery_id_list))
                .options(selectinload(SalesDeliveryHeader.lines))
            )
            d_rows = await self._session.execute(d_stmt)
            deliveries = list(d_rows.scalars().unique().all())
            if len(deliveries) != len(delivery_id_list):
                raise ERPException(status_code=400, detail="Seçilen teslimatların bir kısmı bulunamadı.")
            for d in deliveries:
                if d.sales_order_id != primary.id:
                    raise ERPException(status_code=400, detail="Seçilen teslimatlar aynı siparişe ait olmalıdır.")
                if (d.status or "").strip().upper() != "POSTED":
                    raise ERPException(
                        status_code=400,
                        detail="Yalnızca kayıtlı (POSTED) teslimatlar faturaya bağlanabilir.",
                    )
                for dl in d.lines:
                    self._accumulate_delivery_line_invoice_cap(primary, dl, qty_cap_by_order_line)
            doc_parts: list[str] = []
            for d in sorted(deliveries, key=lambda x: (x.delivery_date, x.created_at)):
                dn = (d.document_no or "").strip()
                if dn:
                    doc_parts.append(dn)
            if doc_parts:
                line_delivery_label = ", ".join(doc_parts[:5]) + ("…" if len(doc_parts) > 5 else "")
            else:
                line_delivery_label = f"{len(deliveries)} irsaliye"

        document_no = (data.document_no or "").strip()
        if not document_no:
            document_no = await self._next_auto_document_no()

        legacy_one_delivery = delivery_id_list[0] if len(delivery_id_list) == 1 else None
        o_ccy = (primary.currency_code or "TRY").strip().upper()[:3]
        if len(o_ccy) != 3:
            o_ccy = "TRY"
        chosen_due_date = data.due_date or primary.due_date
        header = SalesInvoiceHeader(
            sales_order_id=primary.id,
            partner_id=primary.partner_id,
            currency_code=o_ccy,
            exchange_rate=primary.exchange_rate,
            exchange_rate_date=primary.exchange_rate_date,
            due_date=chosen_due_date,
            sales_delivery_id=legacy_one_delivery,
            invoice_date=data.invoice_date,
            document_no=document_no,
            status="POSTING",
            note=data.note.strip() if data.note else None,
            ship_to_address_snapshot=data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None,
            billing_address_snapshot=data.billing_address_snapshot.strip() if data.billing_address_snapshot else None,
            warehouse_id=wh_id,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()
        for o in orders:
            self._session.add(
                SalesInvoiceOrderLink(
                    sales_invoice_id=header.id,
                    sales_order_id=o.id,
                ),
            )
        for did in delivery_id_list:
            self._session.add(
                SalesInvoiceDeliveryLink(
                    sales_invoice_id=header.id,
                    sales_delivery_id=did,
                ),
            )
        await self._session.flush()

        line_map = {ln.id: ln for o in orders for ln in o.lines}
        voucher_total = Decimal("0")
        voucher_line_rows: list[VoucherLineIn] = []

        for li in data.lines:
            ol = line_map.get(li.sales_order_line_id)
            if not ol:
                raise ERPException(status_code=400, detail="Geçersiz sipariş satırı.")
            ol_order = order_by_line_id[ol.id]
            if ol.line_kind == "PACKAGE_ROOT" and _package_root_has_component_children(ol_order, ol.id):
                raise ERPException(
                    status_code=400,
                    detail="Dinamik paket kök satırına doğrudan fatura satırı eklenmez.",
                )
            if (ol_order.delivery_note_policy or "").strip().upper() == "REQUIRED":
                open_inv = ol.delivered_quantity - ol.invoiced_quantity
            else:
                open_inv = ol.quantity - ol.invoiced_quantity
            if li.quantity > open_inv:
                raise ERPException(status_code=400, detail="Fatura miktarı izin verilen kalan miktarı aşamaz.")
            if delivery_id_list:
                cap = qty_cap_by_order_line.get(ol.id, Decimal("0"))
                if Decimal(str(li.quantity)) > cap:
                    raise ERPException(
                        status_code=400,
                        detail="Fatura miktarı seçilen teslimatlardaki teslim miktarını aşamaz.",
                    )

            # Kullanıcı fatura ekranında birim fiyatı değiştirebilir; verilmişse override kullanılır.
            eff_unit_price = li.unit_price if li.unit_price is not None else ol.unit_price

            line_net, line_tax, line_total = self._line_amount_breakdown_for_voucher(
                quantity=li.quantity,
                unit_price=eff_unit_price,
                discount_percent=ol.line_discount_percent,
                discount_amount=ol.line_discount_amount,
                otv_rate=ol.otv_rate,
                vat_rate=ol.vat_rate,
            )
            voucher_total += line_total

            invoice_no = (document_no or "").strip() or str(header.id)[:8]
            order_no = (ol_order.document_no or "").strip() or str(ol_order.id)[:8]
            delivery_ref = line_delivery_label
            material_code = (ol.material_number_snapshot or "").strip() or str(ol.material_id)[:8]
            material_name = (ol.material_name_snapshot or "").strip() or "Malzeme"
            if line_net > Decimal("0"):
                voucher_line_rows.append(
                    VoucherLineIn(
                        line_no=len(voucher_line_rows) + 1,
                        description=(
                            f"Malzeme matrah: {material_code} - {material_name} | Miktar: {li.quantity} | "
                            f"Sipariş: {order_no} | Teslimat: {delivery_ref} | Fatura: {invoice_no}"
                        )[:500],
                        vat_rate=None,
                        amount_local=line_net.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                        maturity_date=chosen_due_date,
                    )
                )
            if line_tax > Decimal("0"):
                voucher_line_rows.append(
                    VoucherLineIn(
                        line_no=len(voucher_line_rows) + 1,
                        description=(
                            f"Vergi (KDV/OTV): {material_code} - {material_name} | Miktar: {li.quantity} | "
                            f"Sipariş: {order_no} | Teslimat: {delivery_ref} | Fatura: {invoice_no}"
                        )[:500],
                        vat_rate=None,
                        amount_local=line_tax.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                        maturity_date=chosen_due_date,
                    )
                )

            mat = await self._mat_repo.get_by_id(ol.material_id)
            if post_stock_here_by_order[ol_order.id] and mat and mat.stock_management_enabled:
                await self._stock.post_sales_delivery_601(
                    material_id=ol.material_id,
                    quantity=li.quantity,
                    unit_of_measure_id=ol.unit_of_measure_id,
                    warehouse_id=wh_id,
                    reference_type="SALES_INVOICE",
                    reference_id=header.id,
                    reservation_release_qty=Decimal("0"),
                    user_id=user_id,
                )
                await _consume_reservation_for_line(
                    self._session,
                    self._stock,
                    order_line_id=ol.id,
                    warehouse_id=wh_id,
                    consume_qty=li.quantity,
                )

            inv_line = SalesInvoiceLine(
                header_id=header.id,
                line_no=ol.line_no,
                sales_order_line_id=ol.id,
                material_id=ol.material_id,
                material_number_snapshot=ol.material_number_snapshot,
                material_name_snapshot=ol.material_name_snapshot,
                material_type_snapshot=ol.material_type_snapshot,
                unit_of_measure_id=ol.unit_of_measure_id,
                quantity=li.quantity,
                unit_price=eff_unit_price,
                line_discount_percent=ol.line_discount_percent,
                line_discount_amount=ol.line_discount_amount,
                vat_rate=ol.vat_rate,
                otv_rate=ol.otv_rate,
                otv_tax_type_code=getattr(mat, "special_consumption_tax_code", None),
                withholding_tax_code=getattr(mat, "withholding_tax_code", None),
                description_snapshot=ol.description_snapshot,
            )
            self._session.add(inv_line)
            await self._session.flush()
            if eff_unit_price is not None:
                await record_sales_order_line_price_event(
                    self._session,
                    material_id=ol.material_id,
                    effective_date=data.invoice_date,
                    unit_price=Decimal(str(eff_unit_price)),
                    currency_code=(ol_order.currency_code or "TRY").strip().upper()[:3],
                    quantity=li.quantity,
                    entry_kind="sales_invoice_line",
                    reference_id=inv_line.id,
                    partner_id=ol_order.partner_id,
                    notes=(
                        f"Fatura {header.document_no.strip()}"
                        if header.document_no and header.document_no.strip()
                        else f"Fatura ({str(header.id)[:8]}…)"
                    )[:500],
                    created_by=user_id,
                )
            ol.invoiced_quantity += li.quantity

        header.status = "POSTED"
        for order in orders:
            stock_lines: list = []
            for ln in order.lines:
                if ln.line_kind == "NORMAL" or ln.line_kind == "PACKAGE_COMPONENT":
                    pass
                elif ln.line_kind == "PACKAGE_ROOT" and not _package_root_has_component_children(order, ln.id):
                    pass
                else:
                    continue
                m = await self._mat_repo.get_by_id(ln.material_id)
                if m and m.stock_management_enabled:
                    stock_lines.append(ln)
            if stock_lines:
                order.status = order_status_from_stock_managed_lines(stock_lines)
            else:
                alt = [
                    ln
                    for ln in order.lines
                    if ln.line_kind in ("NORMAL", "PACKAGE_COMPONENT")
                    or (ln.line_kind == "PACKAGE_ROOT" and not _package_root_has_component_children(order, ln.id))
                ]
                if alt:
                    order.status = order_status_from_stock_managed_lines(alt)
                else:
                    order.status = "PARTIALLY_INVOICED"

        voucher_total = voucher_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if voucher_total > Decimal("0"):
            if o_ccy == "TRY":
                post_fx = Decimal("1")
            else:
                raw_fx = primary.exchange_rate if primary.exchange_rate is not None else Decimal("1")
                post_fx = Decimal(str(raw_fx))
                if post_fx <= 0:
                    post_fx = Decimal("1")
            await self._auto_post_partner_debit_voucher(
                header=header,
                invoice_date=data.invoice_date,
                amount_local=voucher_total,
                line_rows=voucher_line_rows,
                user_id=user_id,
                partner_id=primary.partner_id,
                currency_code=o_ccy,
                fx_rate=post_fx,
                order_id_for_meta=primary.id,
            )

        await self._session.flush()
        await self._session.refresh(header)
        return header

    async def create_standalone_draft(
        self,
        data: SalesInvoiceStandaloneUpsert,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir fatura satırı girin.")
        await self._assert_partner_usable_for_sales(data.partner_id)
        document_no = (data.document_no or "").strip()
        if not document_no:
            document_no = await self._next_auto_document_no()
        cc = data.currency_code.strip().upper()[:3]
        if len(cc) != 3:
            cc = "TRY"
        header = SalesInvoiceHeader(
            sales_order_id=None,
            partner_id=data.partner_id,
            currency_code=cc,
            exchange_rate=data.exchange_rate,
            exchange_rate_date=data.exchange_rate_date,
            due_date=data.due_date,
            invoice_date=data.invoice_date,
            document_no=document_no,
            status="DRAFT",
            note=data.note.strip() if data.note else None,
            ship_to_address_snapshot=data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None,
            billing_address_snapshot=data.billing_address_snapshot.strip() if data.billing_address_snapshot else None,
            warehouse_id=data.warehouse_id,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()
        for li in data.lines:
            _otv_code: str | None = None
            _wht_code: str | None = None
            if li.material_id is not None:
                _gmat = await self._mat_repo.get_by_id(li.material_id)
                if _gmat is not None:
                    assert_material_usable(_gmat, "sales", line_label=f"Satır {li.line_no}")
                    _otv_code = getattr(_gmat, "special_consumption_tax_code", None)
                    _wht_code = getattr(_gmat, "withholding_tax_code", None)
            self._session.add(
                SalesInvoiceLine(
                    header_id=header.id,
                    line_no=li.line_no,
                    sales_order_line_id=None,
                    material_id=li.material_id,
                    material_number_snapshot=li.material_number_snapshot.strip() if li.material_number_snapshot else None,
                    material_name_snapshot=li.material_name_snapshot.strip() if li.material_name_snapshot else None,
                    material_type_snapshot=li.material_type_snapshot.strip() if li.material_type_snapshot else None,
                    unit_of_measure_id=li.unit_of_measure_id,
                    quantity=li.quantity,
                    unit_price=li.unit_price,
                    line_discount_percent=li.line_discount_percent,
                    line_discount_amount=li.line_discount_amount,
                    vat_rate=li.vat_rate,
                    otv_rate=li.otv_rate,
                    otv_tax_type_code=_otv_code,
                    withholding_tax_code=_wht_code,
                    description_snapshot=li.description_snapshot.strip() if li.description_snapshot else None,
                )
            )
        await self._session.flush()
        await self._session.refresh(header)
        return header

    async def update_standalone_draft(
        self,
        invoice_id: uuid.UUID,
        data: SalesInvoiceStandaloneUpsert,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        _ = user_id
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if inv.sales_order_id is not None and (inv.invoice_kind or "STANDARD").strip().upper() != "CREDIT_NOTE":
            raise ERPException(status_code=400, detail="Yalnızca serbest faturalar bu uç ile güncellenir.")
        if (inv.invoice_kind or "").strip().upper() == "CREDIT_NOTE":
            raise ERPException(status_code=400, detail="İade faturası bu uç ile güncellenemez; credit-note/draft kullanın.")
        if (inv.status or "").strip().upper() != "DRAFT":
            raise ERPException(status_code=400, detail="Yalnızca taslak faturalar güncellenir.")
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir fatura satırı girin.")
        await self._assert_partner_usable_for_sales(data.partner_id)

        inv.partner_id = data.partner_id
        inv.invoice_date = data.invoice_date
        doc = (data.document_no or "").strip()
        if doc:
            inv.document_no = doc
        inv.note = data.note.strip() if data.note else None
        inv.ship_to_address_snapshot = data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None
        inv.billing_address_snapshot = (
            data.billing_address_snapshot.strip() if data.billing_address_snapshot else None
        )
        inv.warehouse_id = data.warehouse_id
        cc2 = data.currency_code.strip().upper()[:3]
        inv.currency_code = cc2 if len(cc2) == 3 else "TRY"
        inv.exchange_rate = data.exchange_rate
        inv.exchange_rate_date = data.exchange_rate_date
        inv.due_date = data.due_date

        for old in list(inv.lines):
            await self._session.delete(old)
        await self._session.flush()
        for li in data.lines:
            _otv_code: str | None = None
            _wht_code: str | None = None
            if li.material_id is not None:
                _gmat = await self._mat_repo.get_by_id(li.material_id)
                if _gmat is not None:
                    assert_material_usable(_gmat, "sales", line_label=f"Satır {li.line_no}")
                    _otv_code = getattr(_gmat, "special_consumption_tax_code", None)
                    _wht_code = getattr(_gmat, "withholding_tax_code", None)
            self._session.add(
                SalesInvoiceLine(
                    header_id=inv.id,
                    line_no=li.line_no,
                    sales_order_line_id=None,
                    material_id=li.material_id,
                    material_number_snapshot=li.material_number_snapshot.strip() if li.material_number_snapshot else None,
                    material_name_snapshot=li.material_name_snapshot.strip() if li.material_name_snapshot else None,
                    material_type_snapshot=li.material_type_snapshot.strip() if li.material_type_snapshot else None,
                    unit_of_measure_id=li.unit_of_measure_id,
                    quantity=li.quantity,
                    unit_price=li.unit_price,
                    line_discount_percent=li.line_discount_percent,
                    line_discount_amount=li.line_discount_amount,
                    vat_rate=li.vat_rate,
                    otv_rate=li.otv_rate,
                    otv_tax_type_code=_otv_code,
                    withholding_tax_code=_wht_code,
                    description_snapshot=li.description_snapshot.strip() if li.description_snapshot else None,
                )
            )
        await self._session.flush()
        await self._session.refresh(inv)
        return inv

    async def post_standalone_invoice(
        self,
        invoice_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if (inv.invoice_kind or "").strip().upper() == "CREDIT_NOTE":
            raise ERPException(status_code=400, detail="İade faturası bu uçta onaylanamaz; credit-note/post kullanın.")
        if inv.sales_order_id is not None:
            raise ERPException(status_code=400, detail="Siparişe bağlı faturalar bu uçta onaylanamaz.")
        if (inv.status or "").strip().upper() != "DRAFT":
            raise ERPException(status_code=400, detail="Yalnızca taslak serbest faturalar onaylanır.")
        if not inv.lines:
            raise ERPException(status_code=400, detail="En az bir fatura satırı gerekir.")
        await self._assert_partner_usable_for_sales(inv.partner_id)

        wh_id = inv.warehouse_id or await self._stock.get_default_warehouse_id()
        if wh_id is None:
            raise ERPException(status_code=400, detail="Depo seçin veya varsayılan depo tanımlayın.")

        inv.status = "POSTING"
        await self._session.flush()

        voucher_total = Decimal("0")
        voucher_line_rows: list[VoucherLineIn] = []
        invoice_no = (inv.document_no or "").strip() or str(inv.id)[:8]
        lines_sorted = sorted(inv.lines, key=lambda x: (x.line_no, x.created_at))

        for il in lines_sorted:
            if il.material_id is None or il.unit_of_measure_id is None:
                raise ERPException(status_code=400, detail="Satır malzeme ve birim eksik.")
            if il.unit_price is None:
                raise ERPException(status_code=400, detail="Satır birim fiyatı gerekli.")
            line_net, line_tax, line_total = self._line_amount_breakdown_for_voucher(
                quantity=il.quantity,
                unit_price=il.unit_price,
                discount_percent=il.line_discount_percent,
                discount_amount=il.line_discount_amount,
                otv_rate=il.otv_rate,
                vat_rate=il.vat_rate,
            )
            voucher_total += line_total
            material_code = (il.material_number_snapshot or "").strip() or str(il.material_id)[:8]
            material_name = (il.material_name_snapshot or "").strip() or "Malzeme"
            if line_net > Decimal("0"):
                voucher_line_rows.append(
                    VoucherLineIn(
                        line_no=len(voucher_line_rows) + 1,
                        description=(
                            f"Malzeme matrah: {material_code} - {material_name} | Miktar: {il.quantity} | "
                            f"Serbest fatura | Fatura: {invoice_no}"
                        )[:500],
                        vat_rate=None,
                        amount_local=line_net.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                        maturity_date=inv.due_date,
                    )
                )
            if line_tax > Decimal("0"):
                voucher_line_rows.append(
                    VoucherLineIn(
                        line_no=len(voucher_line_rows) + 1,
                        description=(
                            f"Vergi (KDV/OTV): {material_code} - {material_name} | Miktar: {il.quantity} | "
                            f"Serbest fatura | Fatura: {invoice_no}"
                        )[:500],
                        vat_rate=None,
                        amount_local=line_tax.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                        maturity_date=inv.due_date,
                    )
                )
            mat = await self._mat_repo.get_by_id(il.material_id)
            if mat and mat.stock_management_enabled:
                await self._stock.post_sales_delivery_601(
                    material_id=il.material_id,
                    quantity=il.quantity,
                    unit_of_measure_id=il.unit_of_measure_id,
                    warehouse_id=wh_id,
                    reference_type="SALES_INVOICE",
                    reference_id=inv.id,
                    reservation_release_qty=Decimal("0"),
                    user_id=user_id,
                )
            up = il.unit_price
            if up is not None:
                await record_sales_order_line_price_event(
                    self._session,
                    material_id=il.material_id,
                    effective_date=inv.invoice_date,
                    unit_price=Decimal(str(up)),
                    currency_code=inv.currency_code.strip().upper()[:3],
                    quantity=il.quantity,
                    entry_kind="sales_invoice_line",
                    reference_id=il.id,
                    partner_id=inv.partner_id,
                    notes=(
                        f"Serbest fatura {inv.document_no.strip()}"
                        if inv.document_no and inv.document_no.strip()
                        else f"Serbest fatura ({str(inv.id)[:8]}…)"
                    )[:500],
                    created_by=user_id,
                )

        inv.status = "POSTED"
        voucher_total = voucher_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        ccy = (inv.currency_code or "TRY").strip().upper()[:3]
        if len(ccy) != 3:
            ccy = "TRY"
        if ccy == "TRY":
            post_fx = Decimal("1")
        else:
            raw_fx = inv.exchange_rate if inv.exchange_rate is not None else Decimal("1")
            post_fx = Decimal(str(raw_fx))
            if post_fx <= 0:
                post_fx = Decimal("1")
        if voucher_total > Decimal("0"):
            await self._auto_post_partner_debit_voucher(
                header=inv,
                invoice_date=inv.invoice_date,
                amount_local=voucher_total,
                line_rows=voucher_line_rows,
                user_id=user_id,
                partner_id=inv.partner_id,
                currency_code=ccy,
                fx_rate=post_fx,
                order_id_for_meta=None,
            )
        await self._session.flush()
        await self._session.refresh(inv)
        return inv

    async def delete_standalone_draft(self, invoice_id: uuid.UUID) -> None:
        stmt = select(SalesInvoiceHeader).where(SalesInvoiceHeader.id == invoice_id)
        inv = (await self._session.execute(stmt)).scalar_one_or_none()
        if not inv:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if inv.sales_order_id is not None and (inv.invoice_kind or "").strip().upper() != "CREDIT_NOTE":
            raise ERPException(status_code=400, detail="Yalnızca serbest veya iade faturası taslakları silinebilir.")
        if (inv.status or "").strip().upper() != "DRAFT":
            raise ERPException(status_code=400, detail="Yalnızca taslak faturalar silinebilir.")
        await self._session.delete(inv)
        await self._session.flush()

    async def _reverse_invoice_stock_movements(
        self,
        *,
        invoice_id: uuid.UUID,
        user_id: uuid.UUID | None,
    ) -> None:
        mov_stmt = (
            select(StockMovement)
            .where(
                StockMovement.reference_type == "SALES_INVOICE",
                StockMovement.reference_id == invoice_id,
                StockMovement.movement_type == "601",
            )
            .order_by(StockMovement.created_at.asc())
        )
        rows = list((await self._session.execute(mov_stmt)).scalars().all())
        for mov in rows:
            already_reversed_stmt = (
                select(StockMovement.id)
                .where(StockMovement.reversed_movement_id == mov.id)
                .limit(1)
            )
            already_reversed = (await self._session.execute(already_reversed_stmt)).scalar_one_or_none()
            if already_reversed:
                continue
            await self._stock.post_movement(
                StockMovementCreate(
                    movement_type="602",
                    material_id=mov.material_id,
                    quantity=mov.quantity,
                    unit_of_measure_id=mov.unit_of_measure_id,
                    warehouse_id=mov.warehouse_id,
                    reference_type="SALES_INVOICE_CANCEL",
                    reference_id=invoice_id,
                    bom_header_id=None,
                    reversed_movement_id=mov.id,
                    note="Satış faturası iptali",
                ),
                user_id=user_id,
            )

    async def _restore_reservation_for_invoice_line(
        self,
        *,
        order_line_id: uuid.UUID,
        restore_qty: Decimal,
    ) -> None:
        if restore_qty <= 0:
            return
        res_stmt = (
            select(SalesStockReservation)
            .where(SalesStockReservation.sales_order_line_id == order_line_id)
            .order_by(SalesStockReservation.created_at.desc())
            .limit(1)
        )
        res = (await self._session.execute(res_stmt)).scalar_one_or_none()
        if not res:
            return
        await self._stock.apply_reservation_delta(
            material_id=res.material_id,
            warehouse_id=res.warehouse_id,
            delta=restore_qty,
        )
        res.quantity_open += restore_qty
        res.status = "open"

    async def _reverse_credit_note_stock_movements(
        self,
        *,
        credit_note_id: uuid.UUID,
        user_id: uuid.UUID | None,
    ) -> None:
        mov_stmt = (
            select(StockMovement)
            .where(
                StockMovement.reference_type == "SALES_CREDIT_NOTE",
                StockMovement.reference_id == credit_note_id,
                StockMovement.movement_type == "603",
            )
            .order_by(StockMovement.created_at.asc())
        )
        rows = list((await self._session.execute(mov_stmt)).scalars().all())
        for mov in rows:
            already_reversed_stmt = (
                select(StockMovement.id)
                .where(StockMovement.reversed_movement_id == mov.id)
                .limit(1)
            )
            already_reversed = (await self._session.execute(already_reversed_stmt)).scalar_one_or_none()
            if already_reversed:
                continue
            await self._stock.post_movement(
                StockMovementCreate(
                    movement_type="604",
                    material_id=mov.material_id,
                    quantity=mov.quantity,
                    unit_of_measure_id=mov.unit_of_measure_id,
                    warehouse_id=mov.warehouse_id,
                    reference_type="SALES_CREDIT_NOTE_CANCEL",
                    reference_id=credit_note_id,
                    bom_header_id=None,
                    reversed_movement_id=mov.id,
                    note="İade faturası iptali",
                ),
                user_id=user_id,
            )

    async def _rollback_posted_credit_note(
        self,
        invoice: SalesInvoiceHeader,
        *,
        user_id: uuid.UUID | None,
    ) -> None:
        if invoice.source_invoice_id is None:
            raise ERPException(status_code=400, detail="İade faturasında kaynak fatura bağlantısı eksik.")
        src_stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == invoice.source_invoice_id)
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        src = (await self._session.execute(src_stmt)).scalar_one_or_none()
        if not src:
            raise ERPException(status_code=400, detail="Kaynak fatura bulunamadı.")
        src_line_map = {ln.id: ln for ln in src.lines}

        await self._reverse_credit_note_stock_movements(credit_note_id=invoice.id, user_id=user_id)

        marker = self._credit_note_voucher_marker(invoice.id)
        voucher_stmt = select(VoucherEntryHeader).where(
            VoucherEntryHeader.voucher_type.in_(_SALES_CREDIT_VOUCHER_TYPES),
            VoucherEntryHeader.bank_counterparty_label.ilike(f"{marker}%"),
        )
        voucher_rows = list((await self._session.execute(voucher_stmt)).scalars().all())
        for v in voucher_rows:
            await self._session.execute(delete(VoucherEntryHeader).where(VoucherEntryHeader.id == v.id))

        order = invoice.sales_order
        line_map = {ln.id: ln for ln in order.lines} if order is not None else {}
        post_stock_here = (
            (order.delivery_note_policy or "").strip().upper() == "NOT_USED"
            if order is not None
            else False
        )
        wh_id = (
            (order.warehouse_id if order is not None else None)
            or invoice.warehouse_id
            or await self._stock.get_default_warehouse_id()
        )

        for il in list(invoice.lines):
            sid = il.source_invoice_line_id
            if sid is None:
                continue
            sl = src_line_map.get(sid)
            if not sl or sl.sales_order_line_id is None or order is None:
                continue
            ol = line_map.get(sl.sales_order_line_id)
            if not ol:
                continue
            q = Decimal(str(il.quantity or 0))
            ol.invoiced_quantity = Decimal(str(ol.invoiced_quantity or Decimal("0"))) + q
            mat = await self._mat_repo.get_by_id(ol.material_id)
            if post_stock_here and mat and mat.stock_management_enabled:
                await _consume_reservation_for_line(
                    self._session,
                    self._stock,
                    order_line_id=ol.id,
                    warehouse_id=wh_id,
                    consume_qty=q,
                )

        await self._session.delete(invoice)
        if order is not None:
            await self._recalculate_order_status_after_invoice_change(order)
        await self._session.flush()

    async def delete_and_rollback(
        self,
        invoice_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> None:
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id == invoice_id)
            .options(
                selectinload(SalesInvoiceHeader.lines),
                selectinload(SalesInvoiceHeader.sales_order).selectinload(SalesOrderHeader.lines),
                selectinload(SalesInvoiceHeader.invoice_order_links)
                .selectinload(SalesInvoiceOrderLink.order)
                .selectinload(SalesOrderHeader.lines),
            )
        )
        invoice = (await self._session.execute(stmt)).scalar_one_or_none()
        if not invoice:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if invoice.status != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı (POSTED) faturalar silinebilir.")
        if (invoice.e_invoice_uuid or "").strip() or (invoice.e_invoice_status or "").strip().upper() in ("SENT", "ACCEPTED"):
            raise ERPException(status_code=400, detail="E-fatura süreçli belgeler silinemez.")

        if (invoice.invoice_kind or "").strip().upper() == "CREDIT_NOTE":
            await self._rollback_posted_credit_note(invoice, user_id=user_id)
            return

        order = invoice.sales_order
        if order is None and not invoice.invoice_order_links:
            await self._reverse_invoice_stock_movements(invoice_id=invoice.id, user_id=user_id)
            marker = f"AUTO_SALES_INVOICE:{invoice.id}"
            voucher_stmt = select(VoucherEntryHeader).where(
                VoucherEntryHeader.voucher_type.in_(_SALES_INVOICE_VOUCHER_TYPES),
                VoucherEntryHeader.bank_counterparty_label.ilike(f"{marker}%"),
            )
            voucher_rows = list((await self._session.execute(voucher_stmt)).scalars().all())
            for v in voucher_rows:
                await self._session.execute(delete(VoucherEntryHeader).where(VoucherEntryHeader.id == v.id))
            await self._session.delete(invoice)
            await self._session.flush()
            return

        orders: list[SalesOrderHeader] = [
            link.order for link in invoice.invoice_order_links if link.order is not None
        ]
        if not orders and order is not None:
            orders = [order]

        line_map: dict[uuid.UUID, SalesOrderLine] = {}
        order_by_line_id: dict[uuid.UUID, SalesOrderHeader] = {}
        for o in orders:
            for ln in o.lines:
                line_map[ln.id] = ln
                order_by_line_id[ln.id] = o
        post_stock_here_by_order = {
            o.id: (o.delivery_note_policy or "").strip().upper() == "NOT_USED" for o in orders
        }

        if any(post_stock_here_by_order.values()):
            await self._reverse_invoice_stock_movements(invoice_id=invoice.id, user_id=user_id)

        for il in list(invoice.lines):
            ol = line_map.get(il.sales_order_line_id) if il.sales_order_line_id else None
            if not ol:
                continue
            ol_order = order_by_line_id[ol.id]
            prev = Decimal(str(ol.invoiced_quantity or Decimal("0")))
            il_qty = Decimal(str(il.quantity or Decimal("0")))
            next_qty = prev - il_qty
            ol.invoiced_quantity = next_qty if next_qty > 0 else Decimal("0")

            mat = await self._mat_repo.get_by_id(ol.material_id)
            if post_stock_here_by_order.get(ol_order.id) and mat and mat.stock_management_enabled:
                await self._restore_reservation_for_invoice_line(
                    order_line_id=ol.id,
                    restore_qty=il_qty,
                )

        marker = f"AUTO_SALES_INVOICE:{invoice.id}"
        voucher_stmt = select(VoucherEntryHeader).where(
            VoucherEntryHeader.voucher_type.in_(_SALES_INVOICE_VOUCHER_TYPES),
            VoucherEntryHeader.bank_counterparty_label.ilike(f"{marker}%"),
        )
        voucher_rows = list((await self._session.execute(voucher_stmt)).scalars().all())
        for v in voucher_rows:
            await self._session.execute(delete(VoucherEntryHeader).where(VoucherEntryHeader.id == v.id))

        await self._session.delete(invoice)

        for order in orders:
            stock_lines: list = []
            for ln in order.lines:
                if ln.line_kind == "NORMAL" or ln.line_kind == "PACKAGE_COMPONENT":
                    pass
                elif ln.line_kind == "PACKAGE_ROOT" and not _package_root_has_component_children(order, ln.id):
                    pass
                else:
                    continue
                m = await self._mat_repo.get_by_id(ln.material_id)
                if m and m.stock_management_enabled:
                    stock_lines.append(ln)

            if order.delivery_note_policy == "REQUIRED":
                if stock_lines:
                    order.status = order_status_from_stock_managed_lines(stock_lines)
                else:
                    alt = [
                        ln
                        for ln in order.lines
                        if ln.line_kind in ("NORMAL", "PACKAGE_COMPONENT")
                        or (ln.line_kind == "PACKAGE_ROOT" and not _package_root_has_component_children(order, ln.id))
                    ]
                    order.status = order_status_from_stock_managed_lines(alt) if alt else "CONFIRMED"
            else:
                has_invoiced = any(Decimal(str(ln.invoiced_quantity or Decimal("0"))) > 0 for ln in stock_lines)
                if has_invoiced:
                    order.status = "PARTIALLY_INVOICED"
                    if stock_lines and all(
                        Decimal(str(ln.invoiced_quantity or Decimal("0"))) >= Decimal(str(ln.quantity or Decimal("0")))
                        for ln in stock_lines
                    ):
                        order.status = "INVOICED"
                else:
                    order.status = "CONFIRMED"

        await self._session.flush()

    async def _assert_invoice_replaceable(self, invoice: SalesInvoiceHeader) -> None:
        """Yerinde güncelleme kilidi: e-Fatura gönderilmiş VEYA (standart faturaya iade kesilmiş) ise değiştirilemez.

        İade faturalarında (CREDIT_NOTE) yalnız e-Fatura kilidi uygulanır.
        """
        if (invoice.e_invoice_uuid or "").strip() or (invoice.e_invoice_status or "").strip().upper() in (
            "SENT",
            "ACCEPTED",
        ):
            raise ERPException(status_code=400, detail="E-fatura süreçli belgeler değiştirilemez.")
        if (invoice.invoice_kind or "STANDARD").strip().upper() == "STANDARD":
            credit_exists = (
                await self._session.execute(
                    select(SalesInvoiceHeader.id)
                    .where(
                        SalesInvoiceHeader.source_invoice_id == invoice.id,
                        SalesInvoiceHeader.invoice_kind == "CREDIT_NOTE",
                        SalesInvoiceHeader.status == "POSTED",
                    )
                    .limit(1)
                )
            ).first()
            if credit_exists is not None:
                raise ERPException(
                    status_code=400,
                    detail="İade faturası kesilmiş satış faturası değiştirilemez; önce iade faturasını silin.",
                )

    async def replace_and_post(
        self,
        invoice_id: uuid.UUID,
        data: SalesInvoiceCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        """Sipariş bazlı kayıtlı satış faturasını yerinde günceller: eski stok/cari geri al → aynı belge no ile yeniden oluştur (tek transaction)."""
        invoice = (
            await self._session.execute(select(SalesInvoiceHeader).where(SalesInvoiceHeader.id == invoice_id))
        ).scalar_one_or_none()
        if not invoice:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if (invoice.status or "").strip().upper() != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı (POSTED) faturalar güncellenir.")
        if (invoice.invoice_kind or "STANDARD").strip().upper() != "STANDARD":
            raise ERPException(status_code=400, detail="İade faturaları bu uçla güncellenmez.")
        await self._assert_invoice_replaceable(invoice)
        old_doc = (invoice.document_no or "").strip()
        await self.delete_and_rollback(invoice_id, user_id=user_id)
        data2 = data.model_copy(update={"document_no": old_doc}) if old_doc else data
        return await self.create_and_post(data2, user_id=user_id)

    async def replace_standalone(
        self,
        invoice_id: uuid.UUID,
        data: SalesInvoiceStandaloneUpsert,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        """Kayıtlı serbest (siparişsiz, standart) faturayı yerinde günceller: rollback → aynı belge no ile yeniden oluştur + onayla."""
        invoice = (
            await self._session.execute(select(SalesInvoiceHeader).where(SalesInvoiceHeader.id == invoice_id))
        ).scalar_one_or_none()
        if not invoice:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if invoice.sales_order_id is not None:
            raise ERPException(status_code=400, detail="Siparişe bağlı faturalar bu uçla güncellenmez.")
        if (invoice.invoice_kind or "STANDARD").strip().upper() != "STANDARD":
            raise ERPException(status_code=400, detail="İade faturaları bu uçla güncellenmez; credit-note/replace kullanın.")
        if (invoice.status or "").strip().upper() != "POSTED":
            raise ERPException(
                status_code=400,
                detail="Bu uç yalnızca kayıtlı serbest faturalar içindir; taslak için /standalone kullanın.",
            )
        await self._assert_invoice_replaceable(invoice)
        old_doc = (invoice.document_no or "").strip()
        await self.delete_and_rollback(invoice_id, user_id=user_id)
        data2 = data.model_copy(update={"document_no": old_doc}) if old_doc else data
        draft = await self.create_standalone_draft(data2, user_id=user_id)
        return await self.post_standalone_invoice(draft.id, user_id=user_id)

    async def replace_credit_note(
        self,
        invoice_id: uuid.UUID,
        data: SalesCreditNoteDraftCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        """Kayıtlı iade faturasını (CREDIT_NOTE) yerinde günceller: rollback → aynı belge no ile yeniden oluştur + onayla. Kilit yalnız e-Fatura."""
        invoice = (
            await self._session.execute(select(SalesInvoiceHeader).where(SalesInvoiceHeader.id == invoice_id))
        ).scalar_one_or_none()
        if not invoice:
            raise ERPException(status_code=404, detail="İade faturası bulunamadı.")
        if (invoice.invoice_kind or "STANDARD").strip().upper() != "CREDIT_NOTE":
            raise ERPException(status_code=400, detail="Belge bir iade faturası değil.")
        if (invoice.status or "").strip().upper() != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı iade faturaları güncellenir.")
        await self._assert_invoice_replaceable(invoice)
        old_doc = (invoice.document_no or "").strip()
        await self.delete_and_rollback(invoice_id, user_id=user_id)
        data2 = data.model_copy(update={"document_no": old_doc}) if old_doc else data
        draft = await self.create_credit_note_draft(data2, user_id=user_id)
        return await self.post_credit_note(draft.id, user_id=user_id)

    async def mark_e_invoice_sent(self, invoice_id: uuid.UUID) -> SalesInvoiceHeader:
        """e-Fatura entegrasyonu öncesi: gönderim zamanı ve yerel UUID ile işaretle."""
        stmt = select(SalesInvoiceHeader).where(SalesInvoiceHeader.id == invoice_id)
        r = await self._session.execute(stmt)
        invoice = r.scalar_one_or_none()
        if not invoice:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if invoice.status != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı (POSTED) faturalar e-Fatura gönderebilir.")
        if (invoice.e_invoice_uuid or "").strip():
            raise ERPException(status_code=409, detail="Bu fatura için e-Fatura UUID zaten kayıtlı.")
        if invoice.e_invoice_sent_at is not None:
            raise ERPException(status_code=409, detail="e-Fatura gönderim zamanı zaten kayıtlı.")
        st = (invoice.e_invoice_status or "").strip().upper()
        if st in ("SENT", "ACCEPTED", "APPROVED", "SUCCESS", "DELIVERED", "COMPLETED"):
            raise ERPException(
                status_code=409,
                detail=f"e-Fatura durumu gönderilmiş kabul ediliyor: {invoice.e_invoice_status}",
            )
        invoice.e_invoice_sent_at = datetime.now(timezone.utc)
        invoice.e_invoice_status = "SENT"
        invoice.e_invoice_uuid = str(uuid.uuid4())
        if not (invoice.e_invoice_type or "").strip():
            invoice.e_invoice_type = "EFATURA"
        await self._session.flush()
        return invoice
