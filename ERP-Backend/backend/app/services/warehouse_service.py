"""Depo tanımları (tenant şeması)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.finance.branch import Branch
from app.models.inventory.warehouse import Warehouse
from app.repositories.warehouse_repository import WarehouseRepository
from app.schemas.warehouse import WarehouseCreate, WarehouseUpdate


class WarehouseService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = WarehouseRepository(session)

    async def _resolve_default_branch_id(self) -> uuid.UUID | None:
        stmt = (
            select(Branch.id)
            .where(Branch.is_default.is_(True), Branch.is_active.is_(True))
            .order_by(Branch.sort_order, Branch.code)
            .limit(1)
        )
        r = await self._session.execute(stmt)
        bid = r.scalar_one_or_none()
        if bid:
            return bid
        stmt2 = select(Branch.id).where(Branch.is_active.is_(True)).order_by(Branch.sort_order, Branch.code).limit(1)
        return (await self._session.execute(stmt2)).scalar_one_or_none()

    async def ensure_default_warehouse(self) -> None:
        """Her zaman tam bir varsayılan depo olsun; stok ve malzeme hareketleri buna bağlanır."""
        rows = await self._repo.list_all(active_only=False)
        if not rows:
            branch_id = await self._resolve_default_branch_id()
            if branch_id is None:
                raise ERPException(
                    status_code=503,
                    detail="Tenant şemasında şube tanımı yok; önce şube senkronizasyonunu tamamlayın.",
                )
            wh = Warehouse(
                code="MAIN",
                name="Merkez depo",
                is_active=True,
                is_default=True,
                branch_id=branch_id,
                address=None,
                sort_order=0,
            )
            self._session.add(wh)
            await self._session.flush()
            return

        defaults = [w for w in rows if w.is_default]
        if len(defaults) > 1:
            keeper_candidates = [w for w in defaults if w.is_active]
            keeper = (
                min(keeper_candidates, key=lambda w: (w.sort_order, w.code))
                if keeper_candidates
                else min(defaults, key=lambda w: (w.sort_order, w.code))
            )
            for w in rows:
                w.is_default = w.id == keeper.id
            await self._session.flush()
            return

        if len(defaults) == 1:
            return

        main = await self._repo.get_by_code("MAIN")
        if main is not None:
            pick_id = main.id
        else:
            actives = [w for w in rows if w.is_active]
            if actives:
                pick_id = min(actives, key=lambda w: (w.sort_order, w.code)).id
            else:
                pick_id = min(rows, key=lambda w: (w.sort_order, w.code)).id

        for w in rows:
            w.is_default = w.id == pick_id
        await self._session.flush()

    async def list_warehouses(self, *, active_only: bool = False) -> list[Warehouse]:
        return await self._repo.list_all(active_only=active_only)

    async def get(self, warehouse_id: uuid.UUID) -> Warehouse | None:
        return await self._repo.get_by_id(warehouse_id)

    async def create(self, body: WarehouseCreate) -> Warehouse:
        code = body.code.strip().upper()
        if code == "MAIN":
            raise ERPException(status_code=400, detail="MAIN kodu sistem merkez deposu için ayrılmıştır.")
        if await self._repo.get_by_code(code):
            raise ERPException(status_code=409, detail="Bu depo kodu zaten kullanılıyor.")
        br = await self._session.get(Branch, body.branch_id)
        if not br or not br.is_active:
            raise ERPException(status_code=400, detail="Şube bulunamadı veya pasif.")

        wh = Warehouse(
            code=code,
            name=body.name.strip(),
            is_active=True,
            is_default=False,
            branch_id=body.branch_id,
            address=body.address.strip() if body.address else None,
            sort_order=body.sort_order,
        )
        self._session.add(wh)
        await self._session.flush()
        await self._session.refresh(wh)
        return wh

    async def update(self, warehouse_id: uuid.UUID, body: WarehouseUpdate) -> Warehouse | None:
        wh = await self._repo.get_by_id(warehouse_id)
        if not wh:
            return None
        if wh.is_default:
            raise ERPException(
                status_code=400,
                detail="Merkez (varsayılan) depo sistem kaydıdır; ad, adres veya durum bu ekrandan değiştirilemez.",
            )
        if body.name is not None:
            wh.name = body.name.strip()
        if body.is_active is not None:
            wh.is_active = body.is_active
        if body.branch_id is not None:
            br = await self._session.get(Branch, body.branch_id)
            if not br or not br.is_active:
                raise ERPException(status_code=400, detail="Şube bulunamadı veya pasif.")
            wh.branch_id = body.branch_id
        if body.address is not None:
            wh.address = body.address.strip() or None
        if body.sort_order is not None:
            wh.sort_order = body.sort_order
        await self._session.flush()
        await self._session.refresh(wh)
        return wh

    async def set_default(self, warehouse_id: uuid.UUID) -> Warehouse | None:
        raise ERPException(
            status_code=400,
            detail="Varsayılan (merkez) depo değiştirilemez; sistem tarafından yönetilir.",
        )
