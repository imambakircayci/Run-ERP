import uuid
from datetime import date, datetime, time, timezone
from typing import Literal

from sqlalchemy import and_, exists, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_invoice_delivery_link import SalesInvoiceDeliveryLink
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_order_line import SalesOrderLine
from app.models.sales.sales_order_header import SalesOrderHeader
from app.repositories.base import BaseRepository


def _append_order_list_filters(
    conds: list,
    *,
    statuses: list[str] | None = None,
    partner_id: uuid.UUID | None = None,
    order_date_from: date | None = None,
    order_date_to: date | None = None,
    document_no: str | None = None,
    currency_code: str | None = None,
    delivery_note_policy: str | None = None,
    quote_reference: str | None = None,
) -> None:
    if statuses:
        conds.append(SalesOrderHeader.status.in_(statuses))
    if partner_id is not None:
        conds.append(SalesOrderHeader.partner_id == partner_id)
    if order_date_from is not None:
        conds.append(SalesOrderHeader.order_date >= order_date_from)
    if order_date_to is not None:
        conds.append(SalesOrderHeader.order_date <= order_date_to)
    if document_no and document_no.strip():
        conds.append(SalesOrderHeader.document_no.ilike(f"%{document_no.strip()}%"))
    if currency_code and currency_code.strip():
        conds.append(SalesOrderHeader.currency_code == currency_code.strip().upper()[:3])
    if delivery_note_policy and delivery_note_policy.strip():
        pol = delivery_note_policy.strip().upper()
        if pol in ("REQUIRED", "NOT_USED"):
            conds.append(SalesOrderHeader.delivery_note_policy == pol)
    if quote_reference and quote_reference.strip():
        conds.append(SalesOrderHeader.quote_reference.ilike(f"%{quote_reference.strip()}%"))


class SalesOrderRepository(BaseRepository[SalesOrderHeader]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(SalesOrderHeader, session)

    async def get_with_lines(self, header_id: uuid.UUID) -> SalesOrderHeader | None:
        stmt = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == header_id)
            .options(
                selectinload(SalesOrderHeader.lines),
                selectinload(SalesOrderHeader.reservations),
                selectinload(SalesOrderHeader.deliveries),
                selectinload(SalesOrderHeader.invoices),
            )
        )
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()

    async def get_for_hard_delete(self, header_id: uuid.UUID) -> SalesOrderHeader | None:
        """Sipariş + satır + rezervasyon + teslimat (taslak irsaliye satırları FK nedeniyle önce silinir)."""
        stmt = (
            select(SalesOrderHeader)
            .where(SalesOrderHeader.id == header_id)
            .options(
                selectinload(SalesOrderHeader.lines),
                selectinload(SalesOrderHeader.reservations),
                selectinload(SalesOrderHeader.deliveries).selectinload(SalesDeliveryHeader.lines),
            )
        )
        r = await self._session.execute(stmt)
        return r.scalar_one_or_none()

    async def list_orders(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        statuses: list[str] | None = None,
        partner_id: uuid.UUID | None = None,
        order_date_from: date | None = None,
        order_date_to: date | None = None,
        created_at_from: date | None = None,
        created_at_to: date | None = None,
        document_no: str | None = None,
        currency_code: str | None = None,
    ) -> list[SalesOrderHeader]:
        stmt = select(SalesOrderHeader).options(
            selectinload(SalesOrderHeader.lines),
            selectinload(SalesOrderHeader.invoices),
            selectinload(SalesOrderHeader.deliveries),
        )
        conds: list = [SalesOrderHeader.order_kind != "RETURN"]
        if statuses:
            conds.append(SalesOrderHeader.status.in_(statuses))
        if partner_id is not None:
            conds.append(SalesOrderHeader.partner_id == partner_id)
        if order_date_from is not None:
            conds.append(SalesOrderHeader.order_date >= order_date_from)
        if order_date_to is not None:
            conds.append(SalesOrderHeader.order_date <= order_date_to)
        if created_at_from is not None:
            start = datetime.combine(created_at_from, time.min, tzinfo=timezone.utc)
            conds.append(SalesOrderHeader.created_at >= start)
        if created_at_to is not None:
            end = datetime.combine(created_at_to, time(23, 59, 59, 999999), tzinfo=timezone.utc)
            conds.append(SalesOrderHeader.created_at <= end)
        if document_no and document_no.strip():
            conds.append(SalesOrderHeader.document_no.ilike(f"%{document_no.strip()}%"))
        if currency_code and currency_code.strip():
            conds.append(SalesOrderHeader.currency_code == currency_code.strip().upper()[:3])
        if conds:
            stmt = stmt.where(and_(*conds))
        stmt = (
            stmt.order_by(SalesOrderHeader.order_date.desc(), SalesOrderHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def list_orders_with_flow_relations(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        statuses: list[str] | None = None,
        partner_id: uuid.UUID | None = None,
        order_date_from: date | None = None,
        order_date_to: date | None = None,
        document_no: str | None = None,
        currency_code: str | None = None,
        delivery_note_policy: str | None = None,
        quote_reference: str | None = None,
    ) -> list[SalesOrderHeader]:
        """Sipariş + satır + teslimat + fatura (akış özeti için)."""
        stmt = (
            select(SalesOrderHeader)
            .options(
                selectinload(SalesOrderHeader.lines),
                selectinload(SalesOrderHeader.deliveries),
                selectinload(SalesOrderHeader.invoices).selectinload(
                    SalesInvoiceHeader.invoice_delivery_links,
                ).selectinload(SalesInvoiceDeliveryLink.delivery),
            )
        )
        conds: list = [SalesOrderHeader.order_kind != "RETURN"]
        _append_order_list_filters(
            conds,
            statuses=statuses,
            partner_id=partner_id,
            order_date_from=order_date_from,
            order_date_to=order_date_to,
            document_no=document_no,
            currency_code=currency_code,
            delivery_note_policy=delivery_note_policy,
            quote_reference=quote_reference,
        )
        stmt = stmt.where(and_(*conds))
        stmt = (
            stmt.order_by(SalesOrderHeader.order_date.desc(), SalesOrderHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def list_return_orders_with_flow_relations(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        statuses: list[str] | None = None,
        partner_id: uuid.UUID | None = None,
        order_date_from: date | None = None,
        order_date_to: date | None = None,
        document_no: str | None = None,
        currency_code: str | None = None,
        delivery_note_policy: str | None = None,
        quote_reference: str | None = None,
    ) -> list[SalesOrderHeader]:
        """İade (RETURN) siparişleri + akış özeti için ilişkiler."""
        stmt = (
            select(SalesOrderHeader)
            .options(
                selectinload(SalesOrderHeader.lines),
                selectinload(SalesOrderHeader.deliveries),
                selectinload(SalesOrderHeader.invoices).selectinload(
                    SalesInvoiceHeader.invoice_delivery_links,
                ).selectinload(SalesInvoiceDeliveryLink.delivery),
            )
        )
        conds: list = [SalesOrderHeader.order_kind == "RETURN"]
        _append_order_list_filters(
            conds,
            statuses=statuses,
            partner_id=partner_id,
            order_date_from=order_date_from,
            order_date_to=order_date_to,
            document_no=document_no,
            currency_code=currency_code,
            delivery_note_policy=delivery_note_policy,
            quote_reference=quote_reference,
        )
        stmt = stmt.where(and_(*conds))
        stmt = (
            stmt.order_by(SalesOrderHeader.order_date.desc(), SalesOrderHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

    async def list_orders_for_document_flow_report(
        self,
        *,
        skip: int = 0,
        limit: int = 100,
        statuses: list[str] | None = None,
        partner_id: uuid.UUID | None = None,
        order_date_from: date | None = None,
        order_date_to: date | None = None,
        document_no: str | None = None,
        currency_code: str | None = None,
        order_kind_scope: Literal["normal_only", "returns_only", "all"] = "normal_only",
        material_id: uuid.UUID | None = None,
        delivery_date_from: date | None = None,
        delivery_date_to: date | None = None,
        invoice_date_from: date | None = None,
        invoice_date_to: date | None = None,
    ) -> list[SalesOrderHeader]:
        """Sipariş + satır + teslimat satırları + fatura satırları (belge akış raporu için)."""
        stmt = (
            select(SalesOrderHeader)
            .options(
                selectinload(SalesOrderHeader.lines),
                selectinload(SalesOrderHeader.deliveries).selectinload(SalesDeliveryHeader.lines),
                selectinload(SalesOrderHeader.invoices).selectinload(SalesInvoiceHeader.lines),
                selectinload(SalesOrderHeader.invoices).selectinload(
                    SalesInvoiceHeader.invoice_delivery_links,
                ).selectinload(SalesInvoiceDeliveryLink.delivery),
            )
        )
        conds: list = []
        if order_kind_scope == "normal_only":
            conds.append(SalesOrderHeader.order_kind != "RETURN")
        elif order_kind_scope == "returns_only":
            conds.append(SalesOrderHeader.order_kind == "RETURN")
        if statuses:
            conds.append(SalesOrderHeader.status.in_(statuses))
        if partner_id is not None:
            conds.append(SalesOrderHeader.partner_id == partner_id)
        if order_date_from is not None:
            conds.append(SalesOrderHeader.order_date >= order_date_from)
        if order_date_to is not None:
            conds.append(SalesOrderHeader.order_date <= order_date_to)
        if document_no and document_no.strip():
            conds.append(SalesOrderHeader.document_no.ilike(f"%{document_no.strip()}%"))
        if currency_code and currency_code.strip():
            conds.append(SalesOrderHeader.currency_code == currency_code.strip().upper()[:3])
        if material_id is not None:
            conds.append(
                exists().where(
                    SalesOrderLine.header_id == SalesOrderHeader.id,
                    SalesOrderLine.material_id == material_id,
                ),
            )

        invoice_date_any = invoice_date_from is not None or invoice_date_to is not None
        if invoice_date_any:
            inv_exist = SalesInvoiceHeader.sales_order_id == SalesOrderHeader.id
            inv_subconds = []
            if invoice_date_from is not None:
                inv_subconds.append(SalesInvoiceHeader.invoice_date >= invoice_date_from)
            if invoice_date_to is not None:
                inv_subconds.append(SalesInvoiceHeader.invoice_date <= invoice_date_to)
            stmt_inv = exists().where(and_(inv_exist, SalesInvoiceHeader.status == "POSTED", *inv_subconds))
            conds.append(stmt_inv)

        delivery_date_any = delivery_date_from is not None or delivery_date_to is not None
        if delivery_date_any:
            del_exist = SalesDeliveryHeader.sales_order_id == SalesOrderHeader.id
            del_subconds = []
            if delivery_date_from is not None:
                del_subconds.append(SalesDeliveryHeader.delivery_date >= delivery_date_from)
            if delivery_date_to is not None:
                del_subconds.append(SalesDeliveryHeader.delivery_date <= delivery_date_to)
            stmt_del = exists().where(and_(del_exist, SalesDeliveryHeader.status == "POSTED", *del_subconds))
            conds.append(stmt_del)

        if conds:
            stmt = stmt.where(and_(*conds))
        stmt = (
            stmt.order_by(SalesOrderHeader.order_date.desc(), SalesOrderHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().unique().all())

    async def list_headers_for_credit_check(
        self,
        partner_id: uuid.UUID,
        statuses: list[str],
        *,
        exclude_header_id: uuid.UUID | None = None,
    ) -> list[SalesOrderHeader]:
        stmt = select(SalesOrderHeader).options(selectinload(SalesOrderHeader.lines)).where(
            SalesOrderHeader.partner_id == partner_id,
            SalesOrderHeader.status.in_(statuses),
            SalesOrderHeader.order_kind != "RETURN",
        )
        if exclude_header_id is not None:
            stmt = stmt.where(SalesOrderHeader.id != exclude_header_id)
        r = await self._session.execute(stmt)
        return list(r.scalars().all())
