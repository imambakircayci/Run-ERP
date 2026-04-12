"""Tevkifat kodu repository."""
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory.withholding_code_setting import WithholdingCodeSetting


class WithholdingCodeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_all(self) -> list[WithholdingCodeSetting]:
        result = await self._session.execute(
            select(WithholdingCodeSetting).order_by(WithholdingCodeSetting.code),
        )
        return list(result.scalars().all())

    async def get_by_code(self, code: str) -> WithholdingCodeSetting | None:
        result = await self._session.execute(
            select(WithholdingCodeSetting).where(WithholdingCodeSetting.code == code),
        )
        return result.scalar_one_or_none()

    async def upsert(self, code: str, is_enabled: bool) -> WithholdingCodeSetting:
        existing = await self.get_by_code(code)
        if existing:
            existing.is_enabled = is_enabled
            await self._session.flush()
            return existing
        setting = WithholdingCodeSetting(code=code, is_enabled=is_enabled)
        self._session.add(setting)
        await self._session.flush()
        return setting

    async def bulk_seed(self, codes: list[str]) -> None:
        """Tablo boşsa tüm kodları is_enabled=True olarak seed eder."""
        existing = await self.list_all()
        if existing:
            return
        for code in codes:
            self._session.add(WithholdingCodeSetting(code=code, is_enabled=True))
        await self._session.flush()
