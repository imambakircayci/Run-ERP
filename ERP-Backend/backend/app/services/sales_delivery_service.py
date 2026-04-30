"""Satış teslimatı — irsaliye zorunlu siparişlerde 601 ve rezerv tüketimi."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.inventory.material_price_history import MaterialPriceHistory
from app.models.inventory.stock_movement import StockMovement
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_delivery_line import SalesDeliveryLine
from app.models.sales.sales_invoice_delivery_link import SalesInvoiceDeliveryLink
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.repositories.material_repository import MaterialRepository
from app.schemas.sales import (
    SalesDeliveryCreate,
    SalesDeliveryDetailResponse,
    SalesDeliveryLineResponse,
    SalesDeliveryListItem,
    SalesDeliveryPatch,
)
from app.schemas.stock import StockMovementCreate
from app.services.material_price_history_writer import record_sales_order_line_price_event
from app.services.sales_order_flow_status import order_status_from_stock_managed_lines
from app.services.stock_service import StockService

ALLOWED_DELIVERY_TRANSPORT = frozenset({"OWN_VEHICLE", "CARGO_COMPANY", "CUSTOMER_PICKUP"})


def component_qty_for_package_delivery(
    root_order_quantity: Decimal,
    component_order_quantity: Decimal,
    delivered_package_quantity: Decimal,
) -> Decimal:
    """Teslim edilen paket adedi için bileşen satırına düşen miktar (sipariş kök/bileşen oranı ile)."""
    if root_order_quantity <= 0:
        raise ERPException(status_code=400, detail="Paket üst satır miktarı geçersiz.")
    return (component_order_quantity / root_order_quantity * delivered_package_quantity).quantize(
        Decimal("0.0001"),
        rounding=ROUND_HALF_UP,
    )


def _parse_transport_method(raw: str | None) -> str | None:
    if raw is None or not str(raw).strip():
        return None
    tm = str(raw).strip().upper()
    if tm not in ALLOWED_DELIVERY_TRANSPORT:
        raise ERPException(
            status_code=400,
            detail="Taşıma yöntemi OWN_VEHICLE, CARGO_COMPANY veya CUSTOMER_PICKUP olmalıdır.",
        )
    return tm


async def _consume_reservation_for_line(
    session: AsyncSession,
    stock: StockService,
    *,
    order_line_id: uuid.UUID,
    warehouse_id: uuid.UUID,
    consume_qty: Decimal,
) -> None:
    stmt = (
        select(SalesStockReservation)
        .where(
            SalesStockReservation.sales_order_line_id == order_line_id,
            SalesStockReservation.status == "open",
        )
        .order_by(SalesStockReservation.created_at)
    )
    r = await session.execute(stmt)
    rows = list(r.scalars().all())
    remaining = consume_qty
    for res in rows:
        if remaining <= 0:
            break
        if res.quantity_open <= 0:
            continue
        take = min(res.quantity_open, remaining)
        await stock.apply_reservation_delta(
            material_id=res.material_id,
            warehouse_id=warehouse_id,
            delta=-take,
        )
        res.quantity_open -= take
        remaining -= take
        if res.quantity_open <= 0:
            res.status = "closed"
    if remaining > 0:
        raise ERPException(
            status_code=409,
            detail="Rezerv tüketimi tamamlanamadı; açık rezerv yetersiz.",
        )


class SalesDeliveryService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id
        self._stock = StockService(session, tenant_id=tenant_id)
        self._mat_repo = MaterialRepository(session)

    @staticmethod
    def _money_decimal(val: object) -> Decimal:
        if val is None:
            return Decimal("0")
        if isinstance(val, Decimal):
            return val
        try:
            return Decimal(str(val))
        except Exception:
            return Decimal("0")

    @staticmethod
    def _delivery_header_total_qty(delivery: SalesDeliveryHeader) -> Decimal:
        return sum((SalesDeliveryService._money_decimal(dl.quantity) for dl in delivery.lines), start=Decimal("0"))

    @staticmethod
    def _uninvoiced_qty_delivery_minus_invoices(
        delivery_id: uuid.UUID,
        del_total: Decimal,
        posted_inv_ids_for_this_delivery: set[uuid.UUID],
        inv_line_qty_sum: dict[uuid.UUID, Decimal],
        inv_linked_delivery_ids: dict[uuid.UUID, set[uuid.UUID]],
        delivery_totals_by_id: dict[uuid.UUID, Decimal],
    ) -> Decimal:
        """
        Kalan faturalanabilir (teslimat belgesi bazında):
        teslimat satır toplamı − bu teslimata bağlı POSTED faturaların satır toplamlarının payı.
        Çoklu irsaliyeli faturada pay, irsaliye teslim miktarlarına orantılı dağıtılır.
        """
        allocated = Decimal("0")
        for inv_id in posted_inv_ids_for_this_delivery:
            linked = inv_linked_delivery_ids.get(inv_id, set())
            if delivery_id not in linked:
                continue
            line_sum = inv_line_qty_sum.get(inv_id, Decimal("0"))
            weight = sum(delivery_totals_by_id.get(d, Decimal("0")) for d in linked)
            if weight <= 0:
                continue
            my_w = delivery_totals_by_id.get(delivery_id, Decimal("0"))
            allocated += line_sum * (my_w / weight)
        left = del_total - allocated
        if left <= 0:
            return Decimal("0")
        return left.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

    async def _posted_invoice_ids_by_delivery(
        self,
        delivery_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, set[uuid.UUID]]:
        out: dict[uuid.UUID, set[uuid.UUID]] = {did: set() for did in delivery_ids}
        if not delivery_ids:
            return out
        link_stmt = (
            select(SalesInvoiceDeliveryLink.sales_invoice_id, SalesInvoiceDeliveryLink.sales_delivery_id)
            .join(SalesInvoiceHeader, SalesInvoiceHeader.id == SalesInvoiceDeliveryLink.sales_invoice_id)
            .where(
                SalesInvoiceDeliveryLink.sales_delivery_id.in_(delivery_ids),
                SalesInvoiceHeader.status == "POSTED",
            )
        )
        lr = await self._session.execute(link_stmt)
        for inv_id, del_id in lr.all():
            out[del_id].add(inv_id)
        leg_stmt = select(SalesInvoiceHeader.id, SalesInvoiceHeader.sales_delivery_id).where(
            SalesInvoiceHeader.sales_delivery_id.in_(delivery_ids),
            SalesInvoiceHeader.status == "POSTED",
        )
        rr = await self._session.execute(leg_stmt)
        for inv_id, del_id in rr.all():
            if del_id is not None:
                out[del_id].add(inv_id)
        return out

    async def _invoice_line_qty_sums_posted(self, invoice_ids: set[uuid.UUID]) -> dict[uuid.UUID, Decimal]:
        if not invoice_ids:
            return {}
        stmt = (
            select(SalesInvoiceHeader)
            .where(SalesInvoiceHeader.id.in_(invoice_ids), SalesInvoiceHeader.status == "POSTED")
            .options(selectinload(SalesInvoiceHeader.lines))
        )
        invs = list((await self._session.execute(stmt)).scalars().unique().all())
        return {inv.id: sum(self._money_decimal(ln.quantity) for ln in inv.lines) for inv in invs}

    async def _invoice_linked_delivery_ids_posted(self, invoice_ids: set[uuid.UUID]) -> dict[uuid.UUID, set[uuid.UUID]]:
        if not invoice_ids:
            return {}
        out: dict[uuid.UUID, set[uuid.UUID]] = {i: set() for i in invoice_ids}
        link_stmt = (
            select(SalesInvoiceDeliveryLink.sales_invoice_id, SalesInvoiceDeliveryLink.sales_delivery_id)
            .join(SalesInvoiceHeader, SalesInvoiceHeader.id == SalesInvoiceDeliveryLink.sales_invoice_id)
            .where(
                SalesInvoiceDeliveryLink.sales_invoice_id.in_(invoice_ids),
                SalesInvoiceHeader.status == "POSTED",
            )
        )
        for inv_id, del_id in (await self._session.execute(link_stmt)).all():
            out[inv_id].add(del_id)
        leg_stmt = select(SalesInvoiceHeader.id, SalesInvoiceHeader.sales_delivery_id).where(
            SalesInvoiceHeader.id.in_(invoice_ids),
            SalesInvoiceHeader.status == "POSTED",
            SalesInvoiceHeader.sales_delivery_id.is_not(None),
        )
        for inv_id, del_id in (await self._session.execute(leg_stmt)).all():
            if del_id is not None:
                out[inv_id].add(del_id)
        return out

    async def _delivery_totals_by_header_ids(self, delivery_ids: set[uuid.UUID]) -> dict[uuid.UUID, Decimal]:
        if not delivery_ids:
            return {}
        stmt = (
            select(SalesDeliveryHeader)
            .options(selectinload(SalesDeliveryHeader.lines))
            .where(SalesDeliveryHeader.id.in_(delivery_ids))
        )
        rows = list((await self._session.execute(stmt)).scalars().unique().all())
        return {h.id: self._delivery_header_total_qty(h) for h in rows}

    async def list_deliveries(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        sales_order_id: uuid.UUID | None = None,
        partner_id: uuid.UUID | None = None,
        delivery_date_from: date | None = None,
        delivery_date_to: date | None = None,
        document_no: str | None = None,
        status: str | None = None,
    ) -> list[SalesDeliveryListItem]:
        stmt = (
            select(SalesDeliveryHeader)
            .options(
                selectinload(SalesDeliveryHeader.lines),
                selectinload(SalesDeliveryHeader.sales_order).selectinload(SalesOrderHeader.lines),
            )
        )
        if partner_id is not None:
            stmt = stmt.join(SalesOrderHeader, SalesOrderHeader.id == SalesDeliveryHeader.sales_order_id).where(
                SalesOrderHeader.partner_id == partner_id,
            )
        if sales_order_id is not None:
            stmt = stmt.where(SalesDeliveryHeader.sales_order_id == sales_order_id)
        if delivery_date_from is not None:
            stmt = stmt.where(SalesDeliveryHeader.delivery_date >= delivery_date_from)
        if delivery_date_to is not None:
            stmt = stmt.where(SalesDeliveryHeader.delivery_date <= delivery_date_to)
        if document_no is not None and document_no.strip():
            stmt = stmt.where(SalesDeliveryHeader.document_no.ilike(f"%{document_no.strip()}%"))
        if status is not None and status.strip():
            stmt = stmt.where(SalesDeliveryHeader.status == status.strip().upper())
        stmt = stmt.order_by(
            SalesDeliveryHeader.delivery_date.desc(),
            SalesDeliveryHeader.created_at.desc(),
        ).offset(max(0, skip)).limit(min(500, max(1, limit)))
        r = await self._session.execute(stmt)
        rows = list(r.scalars().unique().all())
        d_ids = [h.id for h in rows]
        inv_by_d = await self._posted_invoice_ids_by_delivery(d_ids)
        all_inv_ids: set[uuid.UUID] = set()
        for s in inv_by_d.values():
            all_inv_ids |= s
        inv_line_sums = await self._invoice_line_qty_sums_posted(all_inv_ids)
        inv_del_map = await self._invoice_linked_delivery_ids_posted(all_inv_ids)
        extended_d_ids = set(d_ids)
        for s in inv_del_map.values():
            extended_d_ids |= s
        delivery_totals_by_id = await self._delivery_totals_by_header_ids(extended_d_ids)
        items: list[SalesDeliveryListItem] = []
        for h in rows:
            order = h.sales_order
            if order is None:
                continue
            total_qty = delivery_totals_by_id.get(h.id, self._delivery_header_total_qty(h))
            ln_count = len(h.lines)
            inv_ids_set = inv_by_d.get(h.id, set())
            uninvoiced_hint = self._uninvoiced_qty_delivery_minus_invoices(
                h.id,
                total_qty,
                inv_ids_set,
                inv_line_sums,
                inv_del_map,
                delivery_totals_by_id,
            )
            inv_ids_sorted = sorted(inv_ids_set, key=lambda u: str(u))
            inv_count = len(inv_ids_sorted)
            items.append(
                SalesDeliveryListItem(
                    id=h.id,
                    sales_order_id=h.sales_order_id,
                    partner_id=order.partner_id,
                    order_document_no=order.document_no,
                    order_reference_no=order.reference_no,
                    delivery_date=h.delivery_date,
                    document_no=h.document_no,
                    reference_no=h.reference_no,
                    transport_method=h.transport_method,
                    status=h.status,
                    warehouse_id=h.warehouse_id,
                    delivered_line_count=ln_count,
                    delivered_total_qty=total_qty,
                    linked_invoice_count=inv_count,
                    linked_posted_invoice_ids=inv_ids_sorted,
                    uninvoiced_open_total_qty=uninvoiced_hint,
                ),
            )
        return items

    async def get_delivery_detail(self, delivery_id: uuid.UUID) -> SalesDeliveryDetailResponse | None:
        stmt = (
            select(SalesDeliveryHeader)
            .where(SalesDeliveryHeader.id == delivery_id)
            .options(
                selectinload(SalesDeliveryHeader.lines),
                selectinload(SalesDeliveryHeader.sales_order).selectinload(SalesOrderHeader.lines),
            )
        )
        r = await self._session.execute(stmt)
        h = r.scalar_one_or_none()
        if not h or h.sales_order is None:
            return None
        order = h.sales_order
        lines = sorted(h.lines, key=lambda x: x.created_at)
        total_qty = self._delivery_header_total_qty(h)
        inv_by_d = await self._posted_invoice_ids_by_delivery([h.id])
        inv_ids_set = inv_by_d.get(h.id, set())
        inv_line_sums = await self._invoice_line_qty_sums_posted(set(inv_ids_set))
        inv_del_map = await self._invoice_linked_delivery_ids_posted(set(inv_ids_set))
        ext_del_ids: set[uuid.UUID] = {h.id}
        for inv_id in inv_ids_set:
            ext_del_ids |= inv_del_map.get(inv_id, set())
        delivery_totals_by_id = await self._delivery_totals_by_header_ids(ext_del_ids)
        delivery_totals_by_id.setdefault(h.id, total_qty)
        uninvoiced_hint = self._uninvoiced_qty_delivery_minus_invoices(
            h.id,
            total_qty,
            inv_ids_set,
            inv_line_sums,
            inv_del_map,
            delivery_totals_by_id,
        )
        inv_count = len(inv_ids_set)
        return SalesDeliveryDetailResponse(
            id=h.id,
            sales_order_id=h.sales_order_id,
            delivery_date=h.delivery_date,
            document_no=h.document_no,
            reference_no=h.reference_no,
            status=h.status,
            note=h.note,
            ship_to_address_snapshot=h.ship_to_address_snapshot,
            transport_method=h.transport_method,
            driver_name=h.driver_name,
            driver_phone=h.driver_phone,
            vehicle_plate=h.vehicle_plate,
            vehicle_type=h.vehicle_type,
            package_count=h.package_count,
            gross_weight_kg=h.gross_weight_kg,
            volume_m3=h.volume_m3,
            warehouse_id=h.warehouse_id,
            created_by=h.created_by,
            created_at=h.created_at,
            updated_at=h.updated_at,
            lines=[SalesDeliveryLineResponse.model_validate(x) for x in lines],
            partner_id=order.partner_id,
            order_document_no=order.document_no,
            order_reference_no=order.reference_no,
            delivered_total_qty=total_qty,
            linked_invoice_count=inv_count,
            uninvoiced_open_total_qty=uninvoiced_hint,
        )

    async def _load_order(self, order_id: uuid.UUID) -> SalesOrderHeader | None:
        stmt = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == order_id)
            .options(selectinload(SalesOrderHeader.lines))
        )
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()

    async def _next_auto_document_no(self) -> str:
        """İrsaliye belge no: 3 ile başlar, 10 hane (fatura 4…, sipariş/teklif UI ile uyumlu seri ayrımı)."""
        stmt = select(SalesDeliveryHeader.document_no).where(
            SalesDeliveryHeader.document_no.is_not(None),
            SalesDeliveryHeader.document_no.like("3%"),
        )
        rows = (await self._session.execute(stmt)).scalars().all()
        max_no = 3_000_000_000
        for raw in rows:
            if not raw:
                continue
            val = raw.strip()
            if len(val) != 10 or not val.isdigit() or not val.startswith("3"):
                continue
            n = int(val)
            if n > max_no:
                max_no = n
        next_n = max_no + 1
        if next_n > 3_999_999_999:
            raise ERPException(
                status_code=409,
                detail="Teslimat belge numarası üst sınıra ulaştı (3 ile başlayan 10 hane).",
            )
        return str(next_n)

    async def create_and_post(
        self,
        data: SalesDeliveryCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesDeliveryHeader:
        order = await self._load_order(data.sales_order_id)
        if not order:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if order.status not in ("CONFIRMED", "PARTIALLY_DELIVERED", "PARTIALLY_INVOICED"):
            raise ERPException(status_code=400, detail="Sipariş teslimat için uygun durumda değil.")
        if order.delivery_note_policy != "REQUIRED":
            raise ERPException(
                status_code=400,
                detail="Bu siparişte irsaliye kullanılmıyor; stok çıkışı fatura ile yapılır.",
            )
        if not data.lines:
            raise ERPException(status_code=400, detail="En az bir teslim satırı girin.")

        order_wh = order.warehouse_id or await self._stock.get_default_warehouse_id()
        wh_id = data.warehouse_id or order_wh
        if order.warehouse_id is not None and data.warehouse_id is not None and data.warehouse_id != order.warehouse_id:
            raise ERPException(
                status_code=400,
                detail="Teslimat deposu, siparişte seçilen depo ile aynı olmalıdır.",
            )

        doc_no = (data.document_no or "").strip()
        if not doc_no:
            doc_no = await self._next_auto_document_no()

        ref_no = (data.reference_no or "").strip()
        if ref_no and len(ref_no) > 128:
            raise ERPException(status_code=400, detail="Referans / PO en fazla 128 karakter olabilir.")

        header = SalesDeliveryHeader(
            sales_order_id=order.id,
            delivery_date=data.delivery_date,
            document_no=doc_no,
            reference_no=ref_no or None,
            status="POSTING",
            note=data.note.strip() if data.note else None,
            ship_to_address_snapshot=data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None,
            transport_method=_parse_transport_method(data.transport_method),
            driver_name=(data.driver_name.strip() if data.driver_name else None) or None,
            driver_phone=(data.driver_phone.strip() if data.driver_phone else None) or None,
            vehicle_plate=(data.vehicle_plate.strip() if data.vehicle_plate else None) or None,
            vehicle_type=(data.vehicle_type.strip() if data.vehicle_type else None) or None,
            package_count=data.package_count,
            gross_weight_kg=data.gross_weight_kg,
            volume_m3=data.volume_m3,
            warehouse_id=wh_id,
            created_by=user_id,
        )
        self._session.add(header)
        await self._session.flush()

        line_map = {ln.id: ln for ln in order.lines}

        for li in data.lines:
            ol = line_map.get(li.sales_order_line_id)
            if not ol:
                raise ERPException(status_code=400, detail="Geçersiz sipariş satırı.")
            if ol.line_kind == "PACKAGE_ROOT":
                rq = self._money_decimal(ol.quantity)
                if rq <= 0:
                    raise ERPException(status_code=400, detail="Paket üst satır miktarı geçersiz.")
                open_root = rq - self._money_decimal(ol.delivered_quantity)
                if li.quantity > open_root:
                    raise ERPException(status_code=400, detail="Teslim miktarı kalan sipariş miktarını aşamaz.")
                children = [
                    ln
                    for ln in order.lines
                    if ln.parent_line_id == ol.id and ln.line_kind == "PACKAGE_COMPONENT"
                ]
                if not children:
                    raise ERPException(status_code=400, detail="Paket bileşeni bulunamadı.")
                dl = SalesDeliveryLine(
                    header_id=header.id,
                    sales_order_line_id=ol.id,
                    quantity=li.quantity,
                )
                self._session.add(dl)
                await self._session.flush()
                if ol.unit_price is not None:
                    await record_sales_order_line_price_event(
                        self._session,
                        material_id=ol.material_id,
                        effective_date=data.delivery_date,
                        unit_price=Decimal(str(ol.unit_price)),
                        currency_code=order.currency_code.strip().upper()[:3],
                        quantity=li.quantity,
                        entry_kind="sales_delivery_line",
                        reference_id=dl.id,
                        partner_id=order.partner_id,
                        notes=(
                            f"Teslimat {header.document_no.strip()}"
                            if header.document_no and header.document_no.strip()
                            else f"Teslimat ({str(header.id)[:8]}…)"
                        )[:500],
                        created_by=user_id,
                    )
                ol.delivered_quantity += li.quantity
                for ch in children:
                    cq = self._money_decimal(ch.quantity)
                    dq = component_qty_for_package_delivery(rq, cq, li.quantity)
                    open_ch = cq - self._money_decimal(ch.delivered_quantity)
                    if dq > open_ch:
                        raise ERPException(
                            status_code=400,
                            detail="Teslim miktarı paket bileşeni kalanını aşamaz.",
                        )
                    mat = await self._mat_repo.get_by_id(ch.material_id)
                    if not mat:
                        raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
                    if mat.stock_management_enabled and dq > 0:
                        await self._stock.post_sales_delivery_601(
                            material_id=ch.material_id,
                            quantity=dq,
                            unit_of_measure_id=ch.unit_of_measure_id,
                            warehouse_id=wh_id,
                            reference_type="SALES_DELIVERY",
                            reference_id=header.id,
                            reservation_release_qty=Decimal("0"),
                            user_id=user_id,
                        )
                        await _consume_reservation_for_line(
                            self._session,
                            self._stock,
                            order_line_id=ch.id,
                            warehouse_id=wh_id,
                            consume_qty=dq,
                        )
                    ch.delivered_quantity += dq
                continue

            open_qty = ol.quantity - ol.delivered_quantity
            if li.quantity > open_qty:
                raise ERPException(status_code=400, detail="Teslim miktarı kalan sipariş miktarını aşamaz.")
            mat = await self._mat_repo.get_by_id(ol.material_id)
            if not mat:
                raise ERPException(status_code=400, detail="Malzeme bulunamadı.")
            if mat.stock_management_enabled:
                await self._stock.post_sales_delivery_601(
                    material_id=ol.material_id,
                    quantity=li.quantity,
                    unit_of_measure_id=ol.unit_of_measure_id,
                    warehouse_id=wh_id,
                    reference_type="SALES_DELIVERY",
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

            dl = SalesDeliveryLine(
                header_id=header.id,
                sales_order_line_id=ol.id,
                quantity=li.quantity,
            )
            self._session.add(dl)
            await self._session.flush()
            if ol.unit_price is not None:
                await record_sales_order_line_price_event(
                    self._session,
                    material_id=ol.material_id,
                    effective_date=data.delivery_date,
                    unit_price=Decimal(str(ol.unit_price)),
                    currency_code=order.currency_code.strip().upper()[:3],
                    quantity=li.quantity,
                    entry_kind="sales_delivery_line",
                    reference_id=dl.id,
                    partner_id=order.partner_id,
                    notes=(
                        f"Teslimat {header.document_no.strip()}"
                        if header.document_no and header.document_no.strip()
                        else f"Teslimat ({str(header.id)[:8]}…)"
                    )[:500],
                    created_by=user_id,
                )
            ol.delivered_quantity += li.quantity

        header.status = "POSTED"
        stock_lines: list[SalesOrderLine] = []
        for ln in order.lines:
            if ln.line_kind not in ("NORMAL", "PACKAGE_COMPONENT"):
                continue
            m = await self._mat_repo.get_by_id(ln.material_id)
            if m and m.stock_management_enabled:
                stock_lines.append(ln)
        if stock_lines:
            order.status = order_status_from_stock_managed_lines(stock_lines)
        else:
            alt = [ln for ln in order.lines if ln.line_kind in ("NORMAL", "PACKAGE_COMPONENT")]
            order.status = order_status_from_stock_managed_lines(alt) if alt else "CONFIRMED"

        await self._session.flush()
        await self._session.refresh(header)
        return header

    async def _delivery_linked_invoice_ids(self, delivery_id: uuid.UUID) -> set[uuid.UUID]:
        inv_by_d = await self._posted_invoice_ids_by_delivery([delivery_id])
        return inv_by_d.get(delivery_id, set())

    async def _restore_reservation_for_order_line(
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

    async def _reverse_delivery_stock_movements(
        self,
        *,
        delivery_id: uuid.UUID,
        user_id: uuid.UUID | None,
    ) -> None:
        mov_stmt = (
            select(StockMovement)
            .where(
                StockMovement.reference_type == "SALES_DELIVERY",
                StockMovement.reference_id == delivery_id,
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
                    reference_type="SALES_DELIVERY_CANCEL",
                    reference_id=delivery_id,
                    bom_header_id=None,
                    reversed_movement_id=mov.id,
                    note="Satış teslimatı iptali",
                ),
                user_id=user_id,
            )

    async def patch_delivery(
        self,
        delivery_id: uuid.UUID,
        data: SalesDeliveryPatch,
    ) -> SalesDeliveryHeader:
        stmt = (
            select(SalesDeliveryHeader)
            .where(SalesDeliveryHeader.id == delivery_id)
            .options(selectinload(SalesDeliveryHeader.sales_order).selectinload(SalesOrderHeader.lines))
        )
        h = (await self._session.execute(stmt)).scalar_one_or_none()
        if not h:
            raise ERPException(status_code=404, detail="Teslimat bulunamadı.")
        if h.status != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı (POSTED) teslimatlar güncellenebilir.")
        linked = await self._delivery_linked_invoice_ids(delivery_id)
        if linked:
            raise ERPException(
                status_code=400,
                detail="Bu teslimat fatura ile ilişkili; düzenlenemez.",
            )
        fs = data.model_fields_set
        if not fs:
            raise ERPException(status_code=400, detail="Güncellenecek alan yok.")
        if "delivery_date" in fs:
            if data.delivery_date is None:
                raise ERPException(status_code=400, detail="Teslimat tarihi zorunludur.")
            h.delivery_date = data.delivery_date
        if "document_no" in fs:
            raw = data.document_no
            h.document_no = raw.strip() if raw and raw.strip() else None
        if "note" in fs:
            raw_n = data.note
            h.note = raw_n.strip() if raw_n and raw_n.strip() else None
        if "ship_to_address_snapshot" in fs:
            raw_s = data.ship_to_address_snapshot
            h.ship_to_address_snapshot = raw_s.strip() if raw_s and raw_s.strip() else None
        if "reference_no" in fs:
            ref = (data.reference_no or "").strip()
            if ref and len(ref) > 128:
                raise ERPException(status_code=400, detail="Referans / PO en fazla 128 karakter olabilir.")
            h.reference_no = ref or None
        if "transport_method" in fs:
            h.transport_method = _parse_transport_method(data.transport_method)
        if "driver_name" in fs:
            dn = (data.driver_name or "").strip()
            h.driver_name = dn or None
        if "driver_phone" in fs:
            dp = (data.driver_phone or "").strip()
            h.driver_phone = dp or None
        if "vehicle_plate" in fs:
            vp = (data.vehicle_plate or "").strip()
            h.vehicle_plate = vp or None
        if "vehicle_type" in fs:
            vt = (data.vehicle_type or "").strip()
            h.vehicle_type = vt or None
        if "package_count" in fs:
            h.package_count = data.package_count
        if "gross_weight_kg" in fs:
            h.gross_weight_kg = data.gross_weight_kg
        if "volume_m3" in fs:
            h.volume_m3 = data.volume_m3
        await self._session.flush()
        await self._session.refresh(h)
        return h

    async def delete_posted_delivery(
        self,
        delivery_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
    ) -> None:
        stmt = (
            select(SalesDeliveryHeader)
            .where(SalesDeliveryHeader.id == delivery_id)
            .options(
                selectinload(SalesDeliveryHeader.lines),
                selectinload(SalesDeliveryHeader.sales_order).selectinload(SalesOrderHeader.lines),
            )
        )
        h = (await self._session.execute(stmt)).scalar_one_or_none()
        if not h:
            raise ERPException(status_code=404, detail="Teslimat bulunamadı.")
        if h.status != "POSTED":
            raise ERPException(status_code=400, detail="Yalnızca kayıtlı (POSTED) teslimatlar silinebilir.")
        linked = await self._delivery_linked_invoice_ids(delivery_id)
        if linked:
            raise ERPException(
                status_code=400,
                detail="Bu teslimat fatura ile ilişkili; silinemez.",
            )
        order = h.sales_order
        if not order:
            raise ERPException(status_code=400, detail="Sipariş yüklenemedi.")

        line_map = {ln.id: ln for ln in order.lines}
        line_ids = [dl.id for dl in h.lines]
        if line_ids:
            await self._session.execute(
                delete(MaterialPriceHistory).where(
                    MaterialPriceHistory.entry_kind == "sales_delivery_line",
                    MaterialPriceHistory.reference_id.in_(line_ids),
                )
            )

        await self._reverse_delivery_stock_movements(delivery_id=delivery_id, user_id=user_id)

        for dl in sorted(h.lines, key=lambda x: x.created_at):
            ol = line_map.get(dl.sales_order_line_id)
            if not ol:
                continue
            q = self._money_decimal(dl.quantity)
            if ol.line_kind == "PACKAGE_ROOT":
                rq = self._money_decimal(ol.quantity)
                if rq <= 0:
                    continue
                children = [
                    ln
                    for ln in order.lines
                    if ln.parent_line_id == ol.id and ln.line_kind == "PACKAGE_COMPONENT"
                ]
                for ch in children:
                    cq = self._money_decimal(ch.quantity)
                    dq = component_qty_for_package_delivery(rq, cq, q)
                    mat = await self._mat_repo.get_by_id(ch.material_id)
                    if mat and mat.stock_management_enabled and dq > 0:
                        await self._restore_reservation_for_order_line(order_line_id=ch.id, restore_qty=dq)
                    next_cd = ch.delivered_quantity - dq
                    ch.delivered_quantity = next_cd if next_cd > 0 else Decimal("0")
                next_rd = ol.delivered_quantity - q
                ol.delivered_quantity = next_rd if next_rd > 0 else Decimal("0")
                continue

            mat = await self._mat_repo.get_by_id(ol.material_id)
            if mat and mat.stock_management_enabled:
                await self._restore_reservation_for_order_line(order_line_id=ol.id, restore_qty=q)
            next_del = ol.delivered_quantity - q
            ol.delivered_quantity = next_del if next_del > 0 else Decimal("0")

        await self._session.delete(h)

        stock_lines: list[SalesOrderLine] = []
        for ln in order.lines:
            if ln.line_kind not in ("NORMAL", "PACKAGE_COMPONENT"):
                continue
            m = await self._mat_repo.get_by_id(ln.material_id)
            if m and m.stock_management_enabled:
                stock_lines.append(ln)
        if stock_lines:
            order.status = order_status_from_stock_managed_lines(stock_lines)
        else:
            alt = [ln for ln in order.lines if ln.line_kind in ("NORMAL", "PACKAGE_COMPONENT")]
            order.status = order_status_from_stock_managed_lines(alt) if alt else "CONFIRMED"

        await self._session.flush()
