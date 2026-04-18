import uuid

from fastapi import APIRouter, Depends, Request

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, verify_system_api_key
from app.core.navigation_catalog import get_navigation_catalog
from app.models.user import User
from app.schemas.authorization import (
    NavigationCatalogResponse,
    NavigationRouteResponseItem,
)
from app.schemas.common import APIResponse
from app.services.tenant_service import TenantService

router = APIRouter()


def _build_catalog_response(
    *,
    screen_override_route_ids: set[str] | None = None,
) -> NavigationCatalogResponse:
    catalog = get_navigation_catalog()
    all_route_items = catalog["routes"]
    if screen_override_route_ids:
        allowed = set(screen_override_route_ids)
        route_items = [item for item in all_route_items if item.id in allowed]
    else:
        route_items = list(all_route_items)

    return NavigationCatalogResponse(
        routes=[
            NavigationRouteResponseItem(
                id=item.id,
                href=item.href,
                label=item.label,
                kind=item.kind,
                required=list(item.required),
                icon=item.icon,
                order=item.order,
                section_root=item.section_root,
                show_in_sidebar=item.show_in_sidebar,
                show_in_quick_actions=item.show_in_quick_actions,
                end=item.end,
                match_prefix=item.match_prefix,
                quick_action_title=item.quick_action_title,
                quick_action_description=item.quick_action_description,
                parent_href=item.parent_href,
                required_any=list(item.required_any) if item.required_any else None,
            )
            for item in route_items
        ],
        screen_override_route_ids=sorted(screen_override_route_ids or []),
    )


@router.get("/catalog", response_model=APIResponse)
async def get_authorization_catalog(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    _user: User = Depends(get_current_user),
) -> APIResponse:
    tenant_id = uuid.UUID(request.state.tenant_id)
    tenant = await TenantService(session).get_tenant(tenant_id)
    configured_route_ids = set(tenant.screen_override_route_ids or []) if tenant else set()
    override_route_ids = configured_route_ids if configured_route_ids else None
    data = _build_catalog_response(
        screen_override_route_ids=override_route_ids,
    )

    return APIResponse(data=data.model_dump(mode="json"))


@router.get(
    "/system-catalog",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def get_system_authorization_catalog() -> APIResponse:
    data = _build_catalog_response()

    return APIResponse(data=data.model_dump(mode="json"))
