from fastapi import APIRouter, Depends

from app.api.deps import get_current_user, verify_system_api_key
from app.core.permissions import get_permission_catalog
from app.models.user import User
from app.schemas.authorization import (
    AuthorizationCatalogResponse,
    PermissionCatalogResponseItem,
    PermissionRouteResponseItem,
)
from app.schemas.common import APIResponse

router = APIRouter()


def _build_catalog_response() -> AuthorizationCatalogResponse:
    catalog = get_permission_catalog()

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
            for item in catalog["permissions"]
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
            )
            for item in catalog["routes"]
        ],
    )


@router.get("/catalog", response_model=APIResponse)
async def get_authorization_catalog(
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    data = _build_catalog_response()

    return APIResponse(data=data.model_dump(mode="json"))


@router.get(
    "/system-catalog",
    response_model=APIResponse,
    dependencies=[Depends(verify_system_api_key)],
)
async def get_system_authorization_catalog() -> APIResponse:
    data = _build_catalog_response()

    return APIResponse(data=data.model_dump(mode="json"))
