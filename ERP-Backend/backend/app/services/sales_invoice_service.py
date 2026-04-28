"""Satış faturası — irsaliye yoksa 601 burada; aksi halde yalnızca faturalama."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.models.inventory.stock_movement import StockMovement
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_delivery_line import SalesDeliveryLine
from app.models.sales.sales_invoice_delivery_link import SalesInvoiceDeliveryLink
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_invoice_line import SalesInvoiceLine
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.repositories.material_repository import MaterialRepository
from app.schemas.sales import SalesInvoiceCreate
from app.schemas.stock import StockMovementCreate
from app.schemas.voucher_entry import TotalMoneyIn, VoucherEntryCreate, VoucherLineIn
from app.services.accounting_setup_service import AccountingSetupService
from app.services.sales_delivery_service import _consume_reservation_for_line, component_qty_for_package_delivery
from app.services.material_price_history_writer import record_sales_order_line_price_event
from app.services.sales_order_flow_status import order_status_from_stock_managed_lines
from app.services.stock_service import StockService
from app.services.voucher_entry_service import VoucherEntryService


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
    def _line_total_for_voucher(
        *,
        quantity: Decimal,
        unit_price: Decimal | None,
        discount_percent: Decimal | None,
        discount_amount: Decimal | None,
        otv_rate: Decimal | None,
        vat_rate: Decimal | None,
    ) -> Decimal:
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
        return net + otv + vat

    async def _auto_post_partner_debit_voucher(
        self,
        *,
        header: SalesInvoiceHeader,
        order: SalesOrderHeader,
        invoice_date: date,
        amount_local: Decimal,
        line_rows: list[VoucherLineIn],
        user_id: uuid.UUID | None,
    ) -> None:
        marker = f"AUTO_SALES_INVOICE:{header.id}"
        existing_stmt = (
            select(VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.voucher_type == "PARTNER_DEBIT",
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
                detail="Varsayılan şube bulunamadı; cari borç fişi oluşturulamadı.",
            )

        currency_code = (order.currency_code or "TRY").strip().upper()[:3]
        if len(currency_code) != 3:
            currency_code = "TRY"
        if currency_code == "TRY":
            fx_rate = Decimal("1")
        else:
            raw_fx = order.exchange_rate if order.exchange_rate is not None else Decimal("1")
            fx_rate = Decimal(str(raw_fx))
            if fx_rate <= 0:
                fx_rate = Decimal("1")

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
        meta_text = (
            f"{marker}"
            f"|ORDER_ID:{order.id}"
            f"|DELIVERY_ID:{delivery_ref}"
            f"|INVOICE_NO:{invoice_no}"
        )

        voucher_body = VoucherEntryCreate(
            branch_id=branch.id,
            voucher_type="PARTNER_DEBIT",
            series_code="SF",
            fiscal_year=invoice_date.year,
            document_date=invoice_date,
            total_money=TotalMoneyIn(
                currency_code=currency_code,
                fx_rate=fx_rate,
                amount_local=amount_local,
            ),
            partner_id=order.partner_id,
            header_text=f"Fatura {invoice_no} - Faturasına istinaden kesilen cari fişi",
            bank_counterparty_label=meta_text[:255],
            lines=line_rows,
        )
        try:
            await VoucherEntryService(self._session).create_posted(voucher_body, user_id=user_id)
        except ValueError as exc:
            raise ERPException(status_code=400, detail=f"Cari borç fişi oluşturulamadı: {exc}") from exc

    async def create_and_post(
        self,
        data: SalesInvoiceCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesInvoiceHeader:
        order = await self._load_order(data.sales_order_id)
        if not order:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if order.status in ("DRAFT", "CANCELLED"):
            raise ERPException(status_code=400, detail="Sipariş fatura için uygun durumda değil.")
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir fatura satırı girin.")

        order_wh = order.warehouse_id or await self._stock.get_default_warehouse_id()
        wh_id = data.warehouse_id or order_wh
        if order.warehouse_id is not None and data.warehouse_id is not None and data.warehouse_id != order.warehouse_id:
            raise ERPException(
                status_code=400,
                detail="Fatura stok çıkışı deposu, siparişte seçilen depo ile aynı olmalıdır.",
            )
        post_stock_here = (order.delivery_note_policy or "").strip().upper() == "NOT_USED"

        delivery_id_list = self._resolved_sales_delivery_ids(data)
        deliveries: list[SalesDeliveryHeader] = []
        qty_cap_by_order_line: dict[uuid.UUID, Decimal] = {}
        line_delivery_label = "Yok"
        if delivery_id_list:
            if post_stock_here:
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
                if d.sales_order_id != order.id:
                    raise ERPException(status_code=400, detail="Seçilen teslimatlar aynı siparişe ait olmalıdır.")
                if (d.status or "").strip().upper() != "POSTED":
                    raise ERPException(
                        status_code=400,
                        detail="Yalnızca kayıtlı (POSTED) teslimatlar faturaya bağlanabilir.",
                    )
                for dl in d.lines:
                    self._accumulate_delivery_line_invoice_cap(order, dl, qty_cap_by_order_line)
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
        header = SalesInvoiceHeader(
            sales_order_id=order.id,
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
        for did in delivery_id_list:
            self._session.add(
                SalesInvoiceDeliveryLink(
                    sales_invoice_id=header.id,
                    sales_delivery_id=did,
                ),
            )
        if delivery_id_list:
            await self._session.flush()

        line_map = {ln.id: ln for ln in order.lines}
        voucher_total = Decimal("0")
        voucher_line_rows: list[VoucherLineIn] = []

        for li in data.lines:
            ol = line_map.get(li.sales_order_line_id)
            if not ol:
                raise ERPException(status_code=400, detail="Geçersiz sipariş satırı.")
            if ol.line_kind == "PACKAGE_ROOT" and _package_root_has_component_children(order, ol.id):
                raise ERPException(
                    status_code=400,
                    detail="Dinamik paket kök satırına doğrudan fatura satırı eklenmez.",
                )
            if (order.delivery_note_policy or "").strip().upper() == "REQUIRED":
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

            line_total = self._line_total_for_voucher(
                quantity=li.quantity,
                unit_price=ol.unit_price,
                discount_percent=ol.line_discount_percent,
                discount_amount=ol.line_discount_amount,
                otv_rate=ol.otv_rate,
                vat_rate=ol.vat_rate,
            )
            voucher_total += line_total

            invoice_no = (document_no or "").strip() or str(header.id)[:8]
            order_no = (order.document_no or "").strip() or str(order.id)[:8]
            delivery_ref = line_delivery_label
            material_code = (ol.material_number_snapshot or "").strip() or str(ol.material_id)[:8]
            material_name = (ol.material_name_snapshot or "").strip() or "Malzeme"
            voucher_line_rows.append(
                VoucherLineIn(
                    line_no=len(voucher_line_rows) + 1,
                    description=(
                        f"Malzeme: {material_code} - {material_name} | Miktar: {li.quantity} | "
                        f"Sipariş: {order_no} | Teslimat: {delivery_ref} | Fatura: {invoice_no}"
                    )[:500],
                    vat_rate=ol.vat_rate,
                    amount_local=line_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                    maturity_date=order.due_date,
                )
            )

            mat = await self._mat_repo.get_by_id(ol.material_id)
            if post_stock_here and mat and mat.stock_management_enabled:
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
                sales_order_line_id=ol.id,
                quantity=li.quantity,
            )
            self._session.add(inv_line)
            await self._session.flush()
            if ol.unit_price is not None:
                await record_sales_order_line_price_event(
                    self._session,
                    material_id=ol.material_id,
                    effective_date=data.invoice_date,
                    unit_price=Decimal(str(ol.unit_price)),
                    currency_code=order.currency_code.strip().upper()[:3],
                    quantity=li.quantity,
                    entry_kind="sales_invoice_line",
                    reference_id=inv_line.id,
                    partner_id=order.partner_id,
                    notes=(
                        f"Fatura {header.document_no.strip()}"
                        if header.document_no and header.document_no.strip()
                        else f"Fatura ({str(header.id)[:8]}…)"
                    )[:500],
                    created_by=user_id,
                )
            ol.invoiced_quantity += li.quantity

        header.status = "POSTED"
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
            await self._auto_post_partner_debit_voucher(
                header=header,
                order=order,
                invoice_date=data.invoice_date,
                amount_local=voucher_total,
                line_rows=voucher_line_rows,
                user_id=user_id,
            )

        await self._session.flush()
        await self._session.refresh(header)
        return header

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
            )
        )
        invoice = (await self._session.execute(stmt)).scalar_one_or_none()
        if not invoice:
            raise ERPException(status_code=404, detail="Fatura bulunamadı.")
        if invoice.status != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı (POSTED) faturalar silinebilir.")
        if (invoice.e_invoice_uuid or "").strip() or (invoice.e_invoice_status or "").strip().upper() in ("SENT", "ACCEPTED"):
            raise ERPException(status_code=400, detail="E-fatura süreçli belgeler silinemez.")

        order = invoice.sales_order
        line_map = {ln.id: ln for ln in order.lines}
        post_stock_here = order.delivery_note_policy == "NOT_USED"

        if post_stock_here:
            await self._reverse_invoice_stock_movements(invoice_id=invoice.id, user_id=user_id)

        for il in list(invoice.lines):
            ol = line_map.get(il.sales_order_line_id)
            if not ol:
                continue
            prev = Decimal(str(ol.invoiced_quantity or Decimal("0")))
            il_qty = Decimal(str(il.quantity or Decimal("0")))
            next_qty = prev - il_qty
            ol.invoiced_quantity = next_qty if next_qty > 0 else Decimal("0")

            mat = await self._mat_repo.get_by_id(ol.material_id)
            if post_stock_here and mat and mat.stock_management_enabled:
                await self._restore_reservation_for_invoice_line(
                    order_line_id=ol.id,
                    restore_qty=il_qty,
                )

        marker = f"AUTO_SALES_INVOICE:{invoice.id}"
        voucher_stmt = select(VoucherEntryHeader).where(
            VoucherEntryHeader.voucher_type == "PARTNER_DEBIT",
            VoucherEntryHeader.bank_counterparty_label.ilike(f"{marker}%"),
        )
        voucher_rows = list((await self._session.execute(voucher_stmt)).scalars().all())
        for v in voucher_rows:
            await self._session.execute(delete(VoucherEntryHeader).where(VoucherEntryHeader.id == v.id))

        await self._session.delete(invoice)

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
