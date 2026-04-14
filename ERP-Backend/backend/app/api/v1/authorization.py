import uuid

from fastapi import APIRouter, Depends, Request

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, verify_system_api_key
from app.core.permissions import get_permission_catalog, normalize_permissions
from app.core.ui_layout import route_visible_for_entitlements
from app.models.user import User
from app.schemas.authorization import (
    AuthorizationCatalogResponse,
    PermissionCatalogResponseItem,
    PermissionRouteResponseItem,
)
from app.schemas.common import APIResponse
from app.services.tenant_service import TenantService
from app.services.tenant_license_service import TenantLicenseService

router = APIRouter()


def _build_catalog_response(
    entitled_permissions: set[str] | None = None,
    screen_override_route_ids: set[str] | None = None,
) -> AuthorizationCatalogResponse:
    catalog = get_permission_catalog()
    all_permission_items = catalog["permissions"]
    all_route_items = catalog["routes"]
    permission_items = all_permission_items
    route_items = all_route_items
    has_override = bool(screen_override_route_ids)

    if entitled_permissions is not None and not has_override:
        permission_items = [item for item in all_permission_items if item.key in entitled_permissions]
        route_items = [
            item
            for item in all_route_items
            if route_visible_for_entitlements(item, entitled_permissions)
        ]
    elif has_override:
        route_items = [item for item in all_route_items if item.id in screen_override_route_ids]
        required_permissions: list[str] = []
        for route in route_items:
            required_permissions.extend(route.required)
            if route.required_any:
                required_permissions.extend(route.required_any)
        base_permissions = list(entitled_permissions or set())
        expanded_permissions = set(normalize_permissions([*base_permissions, *required_permissions]))
        permission_items = [item for item in all_permission_items if item.key in expanded_permissions]

    return AuthorizationCatalogResponse(
        permissions=[
            PermissionCatalogResponseItem(
                key=item.key,
                label=item.label,
                description=item.description,
                group=item.group,
                kind=item.kind,
                assignable=item.assignable,
                requires=list(item.requires),
            )
            for item in permission_items
        ],
        routes=[
            PermissionRouteResponseItem(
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
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    tenant_id = uuid.UUID(request.state.tenant_id)
    entitled_permissions = await TenantLicenseService(session).get_entitled_permissions_for_user(
        tenant_id=tenant_id,
        schema_name=request.state.schema_name,
        user_id=current_user.id,
    )
    tenant = await TenantService(session).get_tenant(tenant_id)
    configured_route_ids = set(tenant.screen_override_route_ids or []) if tenant else set()
    override_route_ids = configured_route_ids if configured_route_ids else None
    data = _build_catalog_response(
        set(entitled_permissions),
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