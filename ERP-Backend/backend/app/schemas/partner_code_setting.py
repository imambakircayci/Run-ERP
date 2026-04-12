from typing import Any

from pydantic import BaseModel, Field, field_validator


PARTNER_CODE_GROUP_OPTIONS = ("YIGI", "YIGD", "YDGI", "YDGD", "ISTR", "ARZI", "DIGR", "PERS")


def _normalize_group_code(value: Any) -> str:
    text = str(value or "").strip().upper()
    if text not in PARTNER_CODE_GROUP_OPTIONS:
        raise ValueError("Geçersiz muhattap gruplaması.")
    return text


def _normalize_partner_code(value: Any) -> str:
    text = str(value or "").strip().upper()
    if len(text) != 10:
        raise ValueError("Partner kodu tam olarak 10 karakter olmalıdır.")
    if not text.isalnum():
        raise ValueError("Partner kodu yalnızca harf ve rakam içerebilir.")
    if text[-1].isalpha():
        raise ValueError("Partner kodunun son karakteri harf olamaz.")
    return text


class PartnerCodeSettingItem(BaseModel):
    group_code: str
    partner_code: str = Field(..., min_length=10, max_length=10)

    @field_validator("group_code", mode="before")
    @classmethod
    def validate_group_code(cls, value: Any) -> str:
        return _normalize_group_code(value)

    @field_validator("partner_code", mode="before")
    @classmethod
    def validate_partner_code(cls, value: Any) -> str:
        return _normalize_partner_code(value)


class PartnerCodeSettingsUpdateRequest(BaseModel):
    items: list[PartnerCodeSettingItem]


class PartnerCodePreviewResponse(BaseModel):
    group_code: str
    configured_partner_code: str
    next_partner_code: str
