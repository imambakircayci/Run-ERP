import re

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ERPException
from app.models.partner_code_setting import PartnerCodeSetting
from app.repositories.partner_repository import PartnerRepository
from app.schemas.partner_code_setting import (
    PARTNER_CODE_GROUP_OPTIONS,
    PartnerCodePreviewResponse,
    PartnerCodeSettingItem,
)

_TRAILING_NUMBER_RE = re.compile(r"^(?P<prefix>[A-Z0-9]*?)(?P<number>\d+)$")


class PartnerCodeSettingService:
    DEFAULT_GROUP = "YIGI"

    """Rakamsal 10 haneli seed: ilk hane hesap grubunu temsil eder.
    Admin paneli üzerinden override edilebilir; burada saklı default."""
    _DEFAULT_SEEDS: dict[str, str] = {
        "YIGI": "1000000001",  # Yurtiçi grup içi      → 1XXXXXXXXX
        "YIGD": "2000000001",  # Yurtiçi grup dışı     → 2XXXXXXXXX
        "YDGI": "3000000001",  # Yurtdışı grup içi     → 3XXXXXXXXX
        "YDGD": "4000000001",  # Yurtdışı grup dışı    → 4XXXXXXXXX
        "ISTR": "5000000001",  # İştirak               → 5XXXXXXXXX
        "ARZI": "6000000001",  # Arzi                  → 6XXXXXXXXX
        "DIGR": "7000000001",  # Diğer                 → 7XXXXXXXXX
        "PERS": "8000000001",  # Personel              → 8XXXXXXXXX
    }

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._partner_repo = PartnerRepository(session)

    @classmethod
    def _default_partner_code(cls, group_code: str) -> str:
        return cls._DEFAULT_SEEDS.get(group_code, f"{group_code}000001")

    @staticmethod
    def _split_seed(seed: str) -> tuple[str, str]:
        match = _TRAILING_NUMBER_RE.match(seed)
        if not match:
            raise ERPException(status_code=400, detail="Partner kodu ayarı en az bir rakamla bitmelidir.")
        return match.group("prefix"), match.group("number")

    async def list_settings(self) -> list[PartnerCodeSettingItem]:
        result = await self._session.execute(select(PartnerCodeSetting))
        existing = {row.group_code: row for row in result.scalars().all()}

        return [
            PartnerCodeSettingItem(
                group_code=group_code,
                partner_code=existing[group_code].partner_code_seed,
            )
            for group_code in PARTNER_CODE_GROUP_OPTIONS
            if group_code in existing
        ]

    async def save_settings(self, items: list[PartnerCodeSettingItem]) -> list[PartnerCodeSettingItem]:
        if len({item.group_code for item in items}) != len(items):
            raise ERPException(status_code=400, detail="Aynı muhattap gruplaması birden fazla kez gönderilemez.")

        result = await self._session.execute(select(PartnerCodeSetting))
        existing = {row.group_code: row for row in result.scalars().all()}
        incoming_groups = {item.group_code for item in items}

        if incoming_groups:
            await self._session.execute(
                delete(PartnerCodeSetting).where(PartnerCodeSetting.group_code.not_in(incoming_groups))
            )
        else:
            await self._session.execute(delete(PartnerCodeSetting))

        for item in items:
            row = existing.get(item.group_code)
            if row is None:
                self._session.add(
                    PartnerCodeSetting(
                        group_code=item.group_code,
                        partner_code_seed=item.partner_code,
                    ),
                )
            else:
                row.partner_code_seed = item.partner_code

        await self._session.flush()
        return await self.list_settings()

    async def preview_next_code(self, group_code: str | None) -> PartnerCodePreviewResponse:
        normalized_group = (group_code or self.DEFAULT_GROUP).strip().upper()
        if normalized_group not in PARTNER_CODE_GROUP_OPTIONS:
            raise ERPException(status_code=400, detail="Geçersiz muhattap gruplaması.")

        result = await self._session.execute(
            select(PartnerCodeSetting).where(PartnerCodeSetting.group_code == normalized_group),
        )
        setting = result.scalar_one_or_none()
        configured_partner_code = (
            setting.partner_code_seed if setting else self._default_partner_code(normalized_group)
        )

        prefix, number_part = self._split_seed(configured_partner_code)
        digits_len = len(number_part)
        start_number = int(number_part)

        existing_codes = await self._partner_repo.list_codes_starting_with(prefix)
        next_number = start_number

        for existing_code in existing_codes:
            normalized_code = str(existing_code or "").strip().upper()
            if len(normalized_code) != 10:
                continue
            if not normalized_code.startswith(prefix):
                continue
            suffix = normalized_code[len(prefix):]
            if len(suffix) != digits_len or not suffix.isdigit():
                continue
            next_number = max(next_number, int(suffix) + 1)

        next_partner_code = f"{prefix}{str(next_number).zfill(digits_len)}"
        if len(next_partner_code) != 10:
            raise ERPException(
                status_code=400,
                detail="Partner kodu ayarı ile üretilebilecek sonraki değer 10 karakter sınırını aşıyor.",
            )

        return PartnerCodePreviewResponse(
            group_code=normalized_group,
            configured_partner_code=configured_partner_code,
            next_partner_code=next_partner_code,
        )
