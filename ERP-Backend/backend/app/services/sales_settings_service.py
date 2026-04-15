from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sales.sales_settings import SalesSettings
from app.repositories.sales_settings_repository import SalesSettingsRepository
from app.schemas.sales import SalesSettingsPatch


class SalesSettingsService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = SalesSettingsRepository(session)

    async def get_or_create_defaults(self) -> SalesSettings:
        row = await self._repo.get_singleton()
        if row:
            return row
        row = SalesSettings()
        self._session.add(row)
        await self._session.flush()
        await self._session.refresh(row)
        return row

    async def patch(self, data: SalesSettingsPatch) -> SalesSettings:
        row = await self.get_or_create_defaults()
        if data.show_package_components_on_order_screen is not None:
            row.show_package_components_on_order_screen = data.show_package_components_on_order_screen
        if data.show_package_components_on_order_output is not None:
            row.show_package_components_on_order_output = data.show_package_components_on_order_output
        if data.show_package_components_on_invoice is not None:
            row.show_package_components_on_invoice = data.show_package_components_on_invoice
        if data.allow_package_component_price_edit is not None:
            row.allow_package_component_price_edit = data.allow_package_component_price_edit
        if data.allow_cumulative_package_price_edit is not None:
            row.allow_cumulative_package_price_edit = data.allow_cumulative_package_price_edit
        await self._session.flush()
        await self._session.refresh(row)
        return row
