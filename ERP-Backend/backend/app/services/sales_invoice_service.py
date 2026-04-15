"""Satış faturası — irsaliye yoksa 601 burada; aksi halde yalnızca faturalama."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_invoice_line import SalesInvoiceLine
from app.models.sales.sales_order_header import SalesOrderHeader
from app.repositories.material_repository import MaterialRepository
from app.schemas.sales import SalesInvoiceCreate
from app.services.sales_delivery_service import _consume_reservation_for_line
from app.services.stock_service import StockService


class SalesInvoiceService:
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
        post_stock_here = order.delivery_note_policy == "NOT_USED"

        header = SalesInvoiceHeader(
            sales_order_id=order.id,
            sales_delivery_id=data.sales_delivery_id,
            invoice_date=data.invoice_date,
            document_no=data.document_no.strip() if data.document_no else None,
            status="POSTING",
            note=data.note.strip() if data.note else None,
            ship_to_address_snapshot=data.ship_to_address_snapshot.strip() if data.ship_to_address_snapshot else None,
            billing_address_snapshot=data.billing_address_snapshot.strip() if data.billing_address_snapshot else None,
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
                    detail="Dinamik paket kök satırına doğrudan fatura satırı eklenmez.",
                )
            if order.delivery_note_policy == "REQUIRED":
                open_inv = ol.delivered_quantity - ol.invoiced_quantity
            else:
                open_inv = ol.quantity - ol.invoiced_quantity
            if li.quantity > open_inv:
                raise ERPException(status_code=400, detail="Fatura miktarı izin verilen kalan miktarı aşamaz.")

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
            ol.invoiced_quantity += li.quantity

        header.status = "POSTED"
        order.status = "PARTIALLY_INVOICED"
        stock_lines: list = []
        for ln in order.lines:
            if ln.line_kind not in ("NORMAL", "PACKAGE_COMPONENT"):
                continue
            m = await self._mat_repo.get_by_id(ln.material_id)
            if m and m.stock_management_enabled:
                stock_lines.append(ln)
        if stock_lines and all(ln.invoiced_quantity >= ln.quantity for ln in stock_lines):
            order.status = "INVOICED"

        await self._session.flush()
        await self._session.refresh(header)
        return header
