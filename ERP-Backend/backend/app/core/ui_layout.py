"""Kullanıcı UI düzeni (bölüm kısayolları): yalnızca katalogda tanımlı rota id doğrulaması."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.navigation_catalog import CATALOG_ROUTES, CatalogRouteItem
from app.models.user import User

_ROUTE_BY_ID: dict[str, CatalogRouteItem] = {r.id: r for r in CATALOG_ROUTES}


async def filter_pinned_route_ids_for_user(
    *,
    session: AsyncSession,
    tenant_id: uuid.UUID,
    schema_name: str,
    user: User,
    route_ids: list[str],
) -> list[str]:
    """Katalogda tanımlı rota id'lerini sırayı koruyarak döndürür (lisans filtresi yok)."""
    del session, tenant_id, schema_name, user
    seen: set[str] = set()
    out: list[str] = []
    for rid in route_ids:
        if rid in _ROUTE_BY_ID and rid not in seen:
            seen.add(rid)
            out.append(rid)
    return out
