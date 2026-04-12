"""Tenant (public) stok bayrakları."""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.tenant import Tenant


class TenantStockSettingsService:
    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID) -> None:
        self._session = session
        self._tenant_id = tenant_id

    async def get_settings(self) -> Tenant:
        t = await self._session.get(Tenant, self._tenant_id)
        if not t:
            raise ERPException(status_code=404, detail="Tenant bulunamadı.")
        return t

    async def update_multi_warehouse(self, enabled: bool) -> Tenant:
        t = await self.get_settings()
        t.stock_multi_warehouse_enabled = enabled
        await self._session.flush()
        await self._session.refresh(t)
        return t
