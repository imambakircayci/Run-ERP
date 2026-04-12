import uuid

from fastapi import APIRouter, Depends, Request

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_tenant_session, verify_system_api_key
from app.core.permissions import PermissionRouteItem, get_permission_catalog
from app.models.user import User
from app.schemas.authorization import (
    AuthorizationCatalogResponse,
    PermissionCatalogResponseItem,
    PermissionRouteResponseItem,
)
from app.schemas.common import APIResponse
from app.services.tenant_license_service import TenantLicenseService

router = APIRouter()


def _route_visible_for_entitlements(
    item: PermissionRouteItem,
    entitled_permissions: set[str],
) -> bool:
    if getattr(item, "required_any", None):
        return any(p in entitled_permissions for p in item.required_any)
    if not item.required:
        return True
    return all(required in entitled_permissions for required in item.required)


def _build_catalog_response(entitled_permissions: set[str] | None = None) -> AuthorizationCatalogResponse:
    catalog = get_permission_catalog()
    permission_items = catalog["permissions"]
    route_items = catalog["routes"]
    if entitled_permissions is not None:
        permission_items = [item for item in permission_items if item.key in entitled_permissions]
        route_items = [
            item
            for item in route_items
            if _route_visible_for_entitlements(item, entitled_permissions)
        ]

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
    )


@router.get("/catalog", response_model=APIResponse)
async def get_authorization_catalog(
    request: Request,
    session: AsyncSession = Depends(get_tenant_session),
    current_user: User = Depends(get_current_user),
) -> APIResponse:
    entitled_permissions = await TenantLicenseService(session).get_entitled_permissions_for_user(
        tenant_id=uuid.UUID(request.state.tenant_id),
        schema_name=request.state.schema_name,
        user_id=current_user.id,
    )
    data = _build_catalog_response(set(entitled_permissions))

    return APIResponse(data=data.model_dump(mode="json"))


@router.get(
    "/system-catalog",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def get_system_authorization_catalog() -> APIResponse:
    data = _build_catalog_response()

    return APIResponse(data=data.model_dump(mode="json"))
