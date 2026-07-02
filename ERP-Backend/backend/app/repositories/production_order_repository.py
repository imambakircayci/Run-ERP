"""Üretim emri veritabanı erişimi."""

import logging
import uuid
from datetime import date

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.inventory.material_master import MaterialMaster
from app.models.production import ProductionOrder, ProductionOrderUnit
from app.models.sales.sales_order_header import SalesOrderHeader
from app.repositories.base import BaseRepository

logger = logging.getLogger(__name__)


class ProductionOrderRepository(BaseRepository[ProductionOrder]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(ProductionOrder, session)

    async def get_by_id_with_children(
        self, order_id: uuid.UUID, *, for_update: bool = False,
    ) -> ProductionOrder | None:
        stmt = (
            select(ProductionOrder)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
                selectinload(ProductionOrder.units),
            )
            .where(ProductionOrder.id == order_id)
        )
        if for_update:
            # ÜR-2: eşzamanlı release/confirm yarışını önlemek için emir satırını kilitle.
            stmt = stmt.with_for_update(of=ProductionOrder)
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
                selectinload(ProductionOrder.units),
            )
            .where(ProductionOrder.barcode_token == t)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_order_no(self, order_no: str) -> ProductionOrder | None:
        on = (order_no or "").strip()
        if not on:
            return None
        stmt = (
            select(ProductionOrder)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
                selectinload(ProductionOrder.units),
            )
            .where(ProductionOrder.order_no == on)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_open_root_for_sales_line(self, sales_order_line_id: uuid.UUID) -> list[ProductionOrder]:
        """Kök üretim emri (parent yok) — aynı satış satırı için yalnızca bir açık kök beklenir."""
        stmt = (
            select(ProductionOrder)
            .where(
                ProductionOrder.source_sales_order_line_id == sales_order_line_id,
                ProductionOrder.parent_production_order_id.is_(None),
                ProductionOrder.status.not_in(("COMPLETED", "CANCELLED")),
            )
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_open_for_parent_and_material(
        self,
        parent_production_order_id: uuid.UUID,
        material_id: uuid.UUID,
    ) -> list[ProductionOrder]:
        stmt = (
            select(ProductionOrder)
            .where(
                ProductionOrder.parent_production_order_id == parent_production_order_id,
                ProductionOrder.material_id == material_id,
                ProductionOrder.status.not_in(("COMPLETED", "CANCELLED")),
            )
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_by_sales_order(self, sales_order_id: uuid.UUID) -> list[ProductionOrder]:
        stmt = (
            select(ProductionOrder)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
                selectinload(ProductionOrder.units),
            )
            .where(ProductionOrder.source_sales_order_id == sales_order_id)
            .order_by(ProductionOrder.production_level, ProductionOrder.created_at)
        )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def get_order_by_unit_barcode(self, barcode: str) -> ProductionOrder | None:
        b = (barcode or "").strip()
        if not b:
            return None
        stmt = (
            select(ProductionOrder)
            .join(ProductionOrderUnit, ProductionOrderUnit.production_order_id == ProductionOrder.id)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
                selectinload(ProductionOrder.units),
            )
            .where(ProductionOrderUnit.barcode_value == b)
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_unit_by_barcode(self, barcode: str) -> ProductionOrderUnit | None:
        b = (barcode or "").strip()
        if not b:
            return None
        stmt = select(ProductionOrderUnit).where(ProductionOrderUnit.barcode_value == b)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_orders(
        self,
        *,
        status: str | None = None,
        sales_order_id: uuid.UUID | None = None,
        skip: int = 0,
        limit: int = 200,
    ) -> list[ProductionOrder]:
        stmt = (
            select(ProductionOrder)
            .options(
                selectinload(ProductionOrder.components),
                selectinload(ProductionOrder.confirmations),
                selectinload(ProductionOrder.units),
            )
            .order_by(ProductionOrder.target_date.nulls_last(), ProductionOrder.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
        if status and status.strip():
            stmt = stmt.where(ProductionOrder.status == status.strip().upper())
        if sales_order_id is not None:
            stmt = stmt.where(ProductionOrder.source_sales_order_id == sales_order_id)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_sales_sourced_production_orders(
        self,
        *,
        status: str | None,
        sales_order_id: uuid.UUID | None = None,
        document_no_contains: str | None = None,
        material_search: str | None = None,
        target_date_from: date | None = None,
        target_date_to: date | None = None,
        skip: int = 0,
        limit: int = 200,
    ) -> list[ProductionOrder]:
        """Satış siparişi kaynaklı üretim emirleri (source_type=SALES_ORDER)."""
        stmt = select(ProductionOrder).options(
            selectinload(ProductionOrder.components),
            selectinload(ProductionOrder.confirmations),
            selectinload(ProductionOrder.units),
        )
        conditions = [ProductionOrder.source_type == "SALES_ORDER"]

        if status and status.strip():
            conditions.append(ProductionOrder.status == status.strip().upper())

        if sales_order_id is not None:
            conditions.append(ProductionOrder.source_sales_order_id == sales_order_id)

        if document_no_contains and document_no_contains.strip():
            term = f"%{document_no_contains.strip()}%"
            stmt = stmt.outerjoin(SalesOrderHeader, SalesOrderHeader.id == ProductionOrder.source_sales_order_id)
            conditions.append(
                or_(
                    ProductionOrder.sales_order_document_no_snapshot.ilike(term),
                    SalesOrderHeader.document_no.ilike(term),
                ),
            )

        if material_search and material_search.strip():
            term = f"%{material_search.strip()}%"
            stmt = stmt.join(MaterialMaster, MaterialMaster.id == ProductionOrder.material_id)
            conditions.append(or_(MaterialMaster.material_number.ilike(term), MaterialMaster.name.ilike(term)))

        if target_date_from is not None:
            conditions.append(
                and_(
                    ProductionOrder.target_date.is_not(None),
                    ProductionOrder.target_date >= target_date_from,
                ),
            )
        if target_date_to is not None:
            conditions.append(
                and_(
                    ProductionOrder.target_date.is_not(None),
                    ProductionOrder.target_date <= target_date_to,
                ),
            )

        stmt = (
            stmt.where(and_(*conditions))
            .distinct()
            .order_by(ProductionOrder.target_date.nulls_last(), ProductionOrder.created_at.desc())
            .offset(skip)
            .limit(limit)
        )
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

    async def unit_barcode_exists(self, barcode: str) -> bool:
        b = (barcode or "").strip()
        if not b:
            return False
        stmt = select(ProductionOrderUnit.id).where(ProductionOrderUnit.barcode_value == b).limit(1)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none() is not None

    async def list_production_status_for_sales_orders(
        self,
        sales_order_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, tuple[int, int, int]]:
        """Her satış siparişi için (toplam emir, açık emir, tamamlanan emir) sayıları."""
        if not sales_order_ids:
            return {}
        stmt = select(ProductionOrder.source_sales_order_id, ProductionOrder.status).where(
            ProductionOrder.source_sales_order_id.in_(sales_order_ids),
        )
        try:
            result = await self._session.execute(stmt)
        except Exception as exc:
            # Tablo yok, driver/SQLAlchemy sınıfı farklı veya beklenmeyen DB hataları —
            # sipariş/fatura liste ekranı tamamen düşmesin (üretim özeti sıfırlanır).
            logger.warning(
                "list_production_status_for_sales_orders skipped: %s: %s",
                type(exc).__name__,
                exc,
            )
            return {}
        rows = list(result.all())
        acc: dict[uuid.UUID, list[str]] = {}
        for sid, st in rows:
            if sid is None:
                continue
            acc.setdefault(sid, []).append((st or "").strip().upper())
        out: dict[uuid.UUID, tuple[int, int, int]] = {}
        for sid in sales_order_ids:
            statuses = acc.get(sid, [])
            total = len(statuses)
            completed = sum(1 for s in statuses if s == "COMPLETED")
            open_ct = sum(1 for s in statuses if s not in ("COMPLETED", "CANCELLED"))
            out[sid] = (total, open_ct, completed)
        return out
