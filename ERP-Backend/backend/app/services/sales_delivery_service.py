"""Satış teslimatı — irsaliye zorunlu siparişlerde 601 ve rezerv tüketimi."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_delivery_line import SalesDeliveryLine
from app.models.sales.sales_order_header import SalesOrderHeader
from app.models.sales.sales_stock_reservation import SalesStockReservation
from app.repositories.material_repository import MaterialRepository
from app.schemas.sales import SalesDeliveryCreate
from app.services.material_price_history_writer import record_sales_order_line_price_event
from app.services.stock_service import StockService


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

    async def _load_order(self, order_id: uuid.UUID) -> SalesOrderHeader | None:
        stmt = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == order_id)
            .options(selectinload(SalesOrderHeader.lines))
        )
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()

    async def create_and_post(
        self,
        data: SalesDeliveryCreate,
        *,
        user_id: uuid.UUID | None = None,
    ) -> SalesDeliveryHeader:
        order = await self._load_order(data.sales_order_id)
        if not order:
            raise ERPException(status_code=404, detail="Satış siparişi bulunamadı.")
        if order.status not in ("CONFIRMED", "PARTIALLY_DELIVERED"):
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

        header = SalesDeliveryHeader(
            sales_order_id=order.id,
            delivery_date=data.delivery_date,
            document_no=data.document_no.strip() if data.document_no else None,
            status="POSTING",
            note=data.note.strip() if data.note else None,
            ship_to_address_snapshot=data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None,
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
                raise ERPException(
                    status_code=400,
                    detail="Dinamik paket kök satırına doğrudan teslimat girilmez; bileşen satırlarını kullanın.",
                )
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
        order.status = "PARTIALLY_DELIVERED"
        stock_lines: list = []
        for ln in order.lines:
            if ln.line_kind not in ("NORMAL", "PACKAGE_COMPONENT"):
                continue
            m = await self._mat_repo.get_by_id(ln.material_id)
            if m and m.stock_management_enabled:
                stock_lines.append(ln)
        if stock_lines and all(ln.delivered_quantity >= ln.quantity for ln in stock_lines):
            order.status = "DELIVERED"

        await self._session.flush()
        await self._session.refresh(header)
        return header
