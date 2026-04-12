"""Tevkifat kodu API şemaları."""
from pydantic import BaseModel


class WithholdingCodeResponse(BaseModel):
    code: str
    name: str
    rate_numerator: int
    rate_label: str
    is_enabled: bool


class WithholdingCodePatch(BaseModel):
    is_enabled: bool
