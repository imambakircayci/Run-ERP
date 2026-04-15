"""Tevkifat kodu iş mantığı."""
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.withholding_codes import WITHHOLDING_CODE_BY_CODE, WITHHOLDING_CODE_CATALOG
from app.repositories.withholding_code_repository import WithholdingCodeRepository
from app.schemas.withholding_code import WithholdingCodeResponse


class WithholdingCodeService:
    def __init__(self, session: AsyncSession) -> None:
        self._repo = WithholdingCodeRepository(session)

    async def list_codes(self) -> list[WithholdingCodeResponse]:
        """Statik katalogu DB'deki is_enabled değerleriyle birleştirerek döner."""
        rows = await self._repo.list_all()
        enabled_map: dict[str, bool] = {r.code: r.is_enabled for r in rows}
        result = []
        for cat in WITHHOLDING_CODE_CATALOG:
            result.append(
                WithholdingCodeResponse(
                    code=cat.code,
                    name=cat.name,
                    rate_numerator=cat.rate_numerator,
                    rate_label=cat.rate_label,
                    is_enabled=enabled_map.get(cat.code, True),
                ),
            )
        return result

    async def set_enabled(self, code: str, is_enabled: bool) -> WithholdingCodeResponse | None:
        catalog_item = WITHHOLDING_CODE_BY_CODE.get(code)
        if not catalog_item:
            return None
        setting = await self._repo.upsert(code, is_enabled)
        return WithholdingCodeResponse(
            code=catalog_item.code,
            name=catalog_item.name,
            rate_numerator=catalog_item.rate_numerator,
            rate_label=catalog_item.rate_label,
            is_enabled=setting.is_enabled,
        )
