"""Üretim emri veritabanı erişimi."""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.production import ProductionOrder
from app.repositories.base import BaseRepository


class ProductionOrderRepository(BaseRepository[ProductionOrder]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(ProductionOrder, session)

    async def get_by_id_with_children(self, order_id: uuid.UUID) -> ProductionOrder | None:
        stmt = (
            select(ProductionOrder)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
            )
            .where(ProductionOrder.id == order_id)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_barcode_token(self, token: str) -> ProductionOrder | None:
        t = (token or "").strip()
        if not t:
            return None
        stmt = (
            select(ProductionOrder)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
            )
            .where(ProductionOrder.barcode_token == t)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_order_no(self, order_no: str) -> ProductionOrder | None:
        stmt = select(ProductionOrder).where(ProductionOrder.order_no == order_no.strip())
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_open_for_sales_line(self, sales_order_line_id: uuid.UUID) -> list[ProductionOrder]:
        stmt = (
            select(ProductionOrder)
            .where(
                ProductionOrder.source_sales_order_line_id == sales_order_line_id,
                ProductionOrder.status.not_in(("COMPLETED", "CANCELLED")),
            )
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_orders(
        self,
        *,
        status: str | None = None,
        skip: int = 0,
        limit: int = 200,
    ) -> list[ProductionOrder]:
        stmt = (
            select(ProductionOrder)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
            )
            .order_by(ProductionOrder.target_date.nulls_last(), ProductionOrder.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        if status and status.strip():
            stmt = stmt.where(ProductionOrder.status == status.strip().upper())
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_order_nos_with_prefix(self, prefix: str) -> list[str]:
        stmt = select(ProductionOrder.order_no).where(ProductionOrder.order_no.like(f"{prefix}%"))
        result = await self._session.execute(stmt)
        return [r[0] for r in result.all() if r[0]]

    async def barcode_token_exists(self, token: str) -> bool:
        stmt = select(ProductionOrder.id).where(ProductionOrder.barcode_token == token).limit(1)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none() is not None
