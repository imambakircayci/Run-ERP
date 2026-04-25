"""Satış faturası — irsaliye yoksa 601 burada; aksi halde yalnızca faturalama."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.finance.voucher_entry import VoucherEntryHeader
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_invoice_line import SalesInvoiceLine
from app.models.sales.sales_order_header import SalesOrderHeader
from app.repositories.material_repository import MaterialRepository
from app.schemas.sales import SalesInvoiceCreate
from app.schemas.voucher_entry import TotalMoneyIn, VoucherEntryCreate
from app.services.accounting_setup_service import AccountingSetupService
from app.services.sales_delivery_service import _consume_reservation_for_line
from app.services.material_price_history_writer import record_sales_order_line_price_event
from app.services.stock_service import StockService
from app.services.voucher_entry_service import VoucherEntryService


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
        user_id: uuid.UUID | None,
    ) -> None:
        marker = f"AUTO_SALES_INVOICE:{header.id}"
        existing_stmt = (
            select(VoucherEntryHeader.id)
            .where(
                VoucherEntryHeader.voucher_type == "PARTNER_DEBIT",
                VoucherEntryHeader.header_text == marker,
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

        voucher_body = VoucherEntryCreate(
            branch_id=branch.id,
            voucher_type="PARTNER_DEBIT",
            series_code="CARI",
            fiscal_year=invoice_date.year,
            document_date=invoice_date,
            total_money=TotalMoneyIn(
                currency_code=currency_code,
                fx_rate=fx_rate,
                amount_local=amount_local,
            ),
            partner_id=order.partner_id,
            header_text=marker,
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
        post_stock_here = order.delivery_note_policy == "NOT_USED"

        document_no = (data.document_no or "").strip()
        if not document_no:
            document_no = await self._next_auto_document_no()

        header = SalesInvoiceHeader(
            sales_order_id=order.id,
            sales_delivery_id=data.sales_delivery_id,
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

        line_map = {ln.id: ln for ln in order.lines}
        voucher_total = Decimal("0")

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

            voucher_total += self._line_total_for_voucher(
                quantity=li.quantity,
                unit_price=ol.unit_price,
                discount_percent=ol.line_discount_percent,
                discount_amount=ol.line_discount_amount,
                otv_rate=ol.otv_rate,
                vat_rate=ol.vat_rate,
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

        voucher_total = voucher_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if voucher_total > Decimal("0"):
            await self._auto_post_partner_debit_voucher(
                header=header,
                order=order,
                invoice_date=data.invoice_date,
                amount_local=voucher_total,
                user_id=user_id,
            )

        await self._session.flush()
        await self._session.refresh(header)
        return header
