import uuid
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.material_branch import MaterialBranch
from app.models.inventory.material_master import MaterialMaster
from app.models.inventory.stock_movement import StockMovement
from app.repositories.base import BaseRepository


class MaterialRepository(BaseRepository[MaterialMaster]):
    def __init__(self, session: AsyncSession) -> None:
        super().__init__(MaterialMaster, session)

    async def is_material_in_branch(self, material: MaterialMaster, branch_id: uuid.UUID) -> bool:
        """Malzeme, verilen şubede stok bağlamına sahip mi?

        `all_branches` işaretliyse tüm şubelerde geçerli; aksi halde `material_branches`
        bağ tablosunda (malzeme, şube) satırı bulunmalı.
        """
        if getattr(material, "all_branches", False):
            return True
        row = await self._session.scalar(
            select(MaterialBranch.id)
            .where(
                MaterialBranch.material_id == material.id,
                MaterialBranch.branch_id == branch_id,
            )
            .limit(1)
        )
        return row is not None

    async def get_by_material_number(self, material_number: str) -> MaterialMaster | None:
        stmt = select(MaterialMaster).where(MaterialMaster.material_number == material_number)
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_ordered(
        self,
        *,
        skip: int = 0,
        limit: int = 200,
        bundle_type: str | None = None,
        bundles_only: bool = False,
        procurement_types: list[str] | None = None,
        usable_only: bool = False,
    ) -> list[MaterialMaster]:
        stmt = select(MaterialMaster)
        if bundle_type is not None:
            stmt = stmt.where(MaterialMaster.bundle_type == bundle_type)
        elif bundles_only:
            stmt = stmt.where(MaterialMaster.bundle_type.is_not(None))
        if procurement_types:
            stmt = stmt.where(MaterialMaster.procurement_type.in_(procurement_types))
        if usable_only:
            # Bağlam-bağımsız kullanılabilirlik: aktif + kullanımdan kaldırılmamış.
            # (Bağlama özel bloklar — sales/purchase/production_blocked — satır-kabul
            #  guard'ında zorlanır; liste seviyesinde genel filtre bunları içermez.)
            stmt = stmt.where(MaterialMaster.is_active.is_(True))
            stmt = stmt.where(
                (MaterialMaster.discontinuation_date.is_(None))
                | (MaterialMaster.discontinuation_date > date.today())
            )
        if procurement_types:
            stmt = stmt.order_by(MaterialMaster.material_number.asc())
        else:
            stmt = stmt.order_by(MaterialMaster.created_at.desc())
        stmt = stmt.offset(skip).limit(limit)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def list_material_numbers(self) -> list[str]:
        stmt = select(MaterialMaster.material_number)
        result = await self._session.execute(stmt)
        return [row[0] for row in result.all()]

    async def get_movement_quantity_analytics(self, material_id: uuid.UUID) -> dict[str, Any]:
        """101 (alış) ve 601 (satış) hareketlerinden salt okunur miktar özetleri."""
        sm = StockMovement

        async def _last_qty(movement_type: str) -> Decimal | None:
            stmt = (
                select(sm.quantity)
                .where(sm.material_id == material_id, sm.movement_type == movement_type)
                .order_by(sm.movement_date.desc(), sm.id.desc())
                .limit(1)
            )
            r = await self._session.execute(stmt)
            v = r.scalar_one_or_none()
            return v if v is not None else None

        async def _avg_qty(movement_type: str) -> tuple[Decimal | None, int]:
            stmt = select(func.avg(sm.quantity), func.count()).where(
                sm.material_id == material_id,
                sm.movement_type == movement_type,
            )
            r = await self._session.execute(stmt)
            row = r.one()
            avg_v, cnt = row[0], int(row[1] or 0)
            return (avg_v if avg_v is not None else None, cnt)

        last_purchase_qty = await _last_qty("101")
        avg_purchase_qty, purchase_count = await _avg_qty("101")
        last_sales_qty = await _last_qty("601")
        avg_sales_qty, sales_count = await _avg_qty("601")

        return {
            "last_purchase_quantity": last_purchase_qty,
            "average_purchase_quantity": avg_purchase_qty,
            "purchase_receipt_movement_count": purchase_count,
            "last_sales_quantity": last_sales_qty,
            "average_sales_quantity": avg_sales_qty,
            "sales_delivery_movement_count": sales_count,
        }