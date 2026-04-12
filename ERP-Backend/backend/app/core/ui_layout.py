"""Kullanıcı UI düzeni (bölüm kısayolları): rota id doğrulama ve yetki filtresi."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import PERMISSION_ROUTES, PermissionRouteItem
from app.models.user import User
from app.services.tenant_license_service import TenantLicenseService

_ROUTE_BY_ID: dict[str, PermissionRouteItem] = {r.id: r for r in PERMISSION_ROUTES}


def route_visible_for_entitlements(
    item: PermissionRouteItem,
    entitled_permissions: set[str],
) -> bool:
    if getattr(item, "required_any", None):
        return any(p in entitled_permissions for p in item.required_any)
    if not item.required:
        return True
    return all(required in entitled_permissions for required in item.required)


async def filter_pinned_route_ids_for_user(
    *,
    session: AsyncSession,
    tenant_id: uuid.UUID,
    schema_name: str,
    user: User,
    route_ids: list[str],
) -> list[str]:
    """Katalogda var ve kullanıcının lisans/yetki kapsamında olan rota id'lerini sırayı koruyarak döndürür."""
    seen: set[str] = set()
    out: list[str] = []

    if user.is_superuser:
        for rid in route_ids:
            if rid in _ROUTE_BY_ID and rid not in seen:
                seen.add(rid)
                out.append(rid)
        return out

    entitled = await TenantLicenseService(session).get_entitled_permissions_for_user(
        tenant_id=tenant_id,
        schema_name=schema_name,
        user_id=user.id,
    )

    for rid in route_ids:
        route = _ROUTE_BY_ID.get(rid)
        if not route or rid in seen:
            continue
        if route_visible_for_entitlements(route, entitled):
            seen.add(rid)
            out.append(rid)

    return out
