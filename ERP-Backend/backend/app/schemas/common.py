from typing import Any

from pydantic import BaseModel


class APIResponse(BaseModel):
    """Tüm API yanıtları için standart zarf (envelope)."""
    success: bool = True
    message: str | None = None
    data: Any = None


class PaginationMeta(BaseModel):
    page: int
    per_page: int
    total: int
    total_pages: int


class PaginatedResponse(APIResponse):
    meta: PaginationMeta | None = None
