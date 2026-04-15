from typing import Literal

from pydantic import BaseModel, Field


class PermissionCatalogResponseItem(BaseModel):
    key: str
    label: str
    description: str
    group: str
    kind: Literal["screen", "tab", "action"]
    assignable: bool = True
    requires: list[str] = Field(default_factory=list)


class PermissionRouteResponseItem(BaseModel):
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


class AuthorizationCatalogResponse(BaseModel):
    permissions: list[PermissionCatalogResponseItem] = Field(default_factory=list)
    routes: list[PermissionRouteResponseItem] = Field(default_factory=list)
    screen_override_route_ids: list[str] = Field(default_factory=list)