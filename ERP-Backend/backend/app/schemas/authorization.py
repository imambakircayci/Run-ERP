from typing import Literal

from pydantic import BaseModel, Field


class NavigationRouteResponseItem(BaseModel):
    id: str
    href: str
    label: str
    kind: Literal["screen", "tab"]
    required: list[str] = Field(default_factory=list)
    icon: str
    order: int
    section_root: str | None = None
    show_in_sidebar: bool = False
    show_in_quick_actions: bool = False
    end: bool = False
    match_prefix: str | None = None
    quick_action_title: str | None = None
    quick_action_description: str | None = None
    parent_href: str | None = None
    required_any: list[str] | None = None


class NavigationCatalogResponse(BaseModel):
    """Menü kataloğu; kullanıcı başına atanabilir izin listesi yok."""
    routes: list[NavigationRouteResponseItem] = Field(default_factory=list)
    screen_override_route_ids: list[str] = Field(default_factory=list)
