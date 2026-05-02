import uuid
from datetime import date

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sales.sales_delivery_header import SalesDeliveryHeader
from app.models.sales.sales_invoice_delivery_link import SalesInvoiceDeliveryLink
from app.models.sales.sales_invoice_header import SalesInvoiceHeader
from app.models.sales.sales_order_header import SalesOrderHeader
from app.repositories.base import BaseRepository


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
        document_no: str | None = None,
        currency_code: str | None = None,
    ) -> list[SalesOrderHeader]:
        stmt = select(SalesOrderHeader).options(selectinload(SalesOrderHeader.lines))
        conds: list = [SalesOrderHeader.order_kind != "RETURN"]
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
        stmt = stmt.where(and_(*conds))
        stmt = (
            stmt.order_by(SalesOrderHeader.order_date.desc(), SalesOrderHeader.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        r = await self._session.execute(stmt)
        return list(r.scalars().all())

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
