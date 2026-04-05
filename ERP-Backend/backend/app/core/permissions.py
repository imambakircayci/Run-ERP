from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

# Dashboard / tenant app permissions. Superusers bypass these checks.
DASHBOARD_VIEW = "dashboard.home.view"

CARI_VIEW = "dashboard.cari.view"
CARI_CREATE = "dashboard.cari.create"
CARI_UPDATE = "dashboard.cari.update"
CARI_STATUS = "dashboard.cari.status"

USERS_VIEW = "dashboard.users.view"
USERS_CREATE = "dashboard.users.create"
USERS_UPDATE = "dashboard.users.update"
USERS_STATUS = "dashboard.users.status"
USERS_DELETE = "dashboard.users.delete"

PermissionKind = Literal["screen", "tab", "action"]


@dataclass(frozen=True)
class PermissionCatalogItem:
    key: str
    label: str
    description: str
    group: str
    kind: PermissionKind
    assignable: bool = True
    requires: tuple[str, ...] = ()


@dataclass(frozen=True)
class PermissionRouteItem:
    id: str
    href: str
    label: str
    kind: Literal["screen", "tab"]
    required: tuple[str, ...]
    icon: str
    order: int
    section_root: str | None = None
    show_in_sidebar: bool = False
    show_in_quick_actions: bool = False
    end: bool = False
    match_prefix: str | None = None
    quick_action_title: str | None = None
    quick_action_description: str | None = None


PERMISSION_CATALOG: tuple[PermissionCatalogItem, ...] = (
    PermissionCatalogItem(
        key=DASHBOARD_VIEW,
        label="Dashboard ana ekranı",
        description="Müşteri paneli ana dashboard ekranını görüntüler.",
        group="Dashboard",
        kind="screen",
        assignable=True,
    ),
    PermissionCatalogItem(
        key=CARI_VIEW,
        label="Cari modülünü görüntüle",
        description="Cari dashboard ve cari listesi ekranlarını görüntüler.",
        group="Cari Yönetimi",
        kind="screen",
        assignable=True,
    ),
    PermissionCatalogItem(
        key=CARI_CREATE,
        label="Yeni cari oluştur",
        description="Yeni cari kartı oluşturma sekmesini ve kaydetme işlemini açar.",
        group="Cari Yönetimi",
        kind="tab",
        assignable=True,
        requires=(CARI_VIEW,),
    ),
    PermissionCatalogItem(
        key=CARI_UPDATE,
        label="Cari düzenle",
        description="Cari düzenleme ekranını ve güncelleme işlemini açar.",
        group="Cari Yönetimi",
        kind="action",
        assignable=True,
        requires=(CARI_VIEW,),
    ),
    PermissionCatalogItem(
        key=CARI_STATUS,
        label="Cari aktif/pasif işlemleri",
        description="Cari kayıtlarında aktife al ve pasife al işlemlerini açar.",
        group="Cari Yönetimi",
        kind="action",
        assignable=True,
        requires=(CARI_VIEW,),
    ),
    PermissionCatalogItem(
        key=USERS_VIEW,
        label="Kullanıcı ekranı",
        description="Kullanıcı listesini görüntüler.",
        group="Kullanıcılar",
        kind="screen",
        assignable=True,
    ),
    PermissionCatalogItem(
        key=USERS_CREATE,
        label="Kullanıcı oluştur",
        description="Yeni kullanıcı oluşturma işlemini açar.",
        group="Kullanıcılar",
        kind="action",
        assignable=True,
        requires=(USERS_VIEW,),
    ),
    PermissionCatalogItem(
        key=USERS_UPDATE,
        label="Kullanıcı düzenle",
        description="Kullanıcı bilgilerini güncelleme işlemini açar.",
        group="Kullanıcılar",
        kind="action",
        assignable=True,
        requires=(USERS_VIEW,),
    ),
    PermissionCatalogItem(
        key=USERS_STATUS,
        label="Kullanıcı aktif/pasif",
        description="Kullanıcıları aktife alma ve pasife alma işlemini açar.",
        group="Kullanıcılar",
        kind="action",
        assignable=True,
        requires=(USERS_VIEW,),
    ),
    PermissionCatalogItem(
        key=USERS_DELETE,
        label="Kullanıcı sil",
        description="Kullanıcı silme işlemini açar.",
        group="Kullanıcılar",
        kind="action",
        assignable=True,
        requires=(USERS_VIEW,),
    ),
)

PERMISSION_ROUTES: tuple[PermissionRouteItem, ...] = (
    PermissionRouteItem(
        id="dashboard-home",
        href="/dashboard",
        label="Dashboard",
        kind="screen",
        required=(DASHBOARD_VIEW,),
        icon="layout-dashboard",
        order=10,
        show_in_sidebar=True,
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-cari-home",
        href="/dashboard/cari",
        label="Cari yönetimi",
        kind="screen",
        required=(CARI_VIEW,),
        icon="contact-round",
        order=20,
        section_root="/dashboard/cari",
        show_in_sidebar=True,
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-cari-list",
        href="/dashboard/cari/liste",
        label="Cari listesi",
        kind="tab",
        required=(CARI_VIEW,),
        icon="list-ordered",
        order=21,
        section_root="/dashboard/cari",
        show_in_quick_actions=True,
        quick_action_title="Cari listesini aç",
        quick_action_description="Aktif ve pasif kayıtları kontrol edin.",
    ),
    PermissionRouteItem(
        id="dashboard-cari-create",
        href="/dashboard/cari/yeni",
        label="Cari yaratma",
        kind="tab",
        required=(CARI_VIEW, CARI_CREATE),
        icon="user-plus",
        order=22,
        section_root="/dashboard/cari",
        show_in_quick_actions=True,
        quick_action_title="Yeni cari oluştur",
        quick_action_description="Yeni müşteri veya tedarikçi kartı ekleyin.",
    ),
    PermissionRouteItem(
        id="dashboard-cari-edit",
        href="/dashboard/cari/duzenle/[id]",
        label="Cari düzenle",
        kind="tab",
        required=(CARI_VIEW, CARI_UPDATE),
        icon="pencil",
        order=23,
        section_root="/dashboard/cari",
        match_prefix="/dashboard/cari/duzenle/",
    ),
    PermissionRouteItem(
        id="dashboard-cari-view",
        href="/dashboard/cari/goruntule/[id]",
        label="Cari görüntüle",
        kind="tab",
        required=(CARI_VIEW,),
        icon="contact-round",
        order=24,
        section_root="/dashboard/cari",
        match_prefix="/dashboard/cari/goruntule/",
    ),
    PermissionRouteItem(
        id="dashboard-users",
        href="/dashboard/users",
        label="Kullanıcılar",
        kind="screen",
        required=(USERS_VIEW,),
        icon="users",
        order=30,
        show_in_sidebar=True,
        show_in_quick_actions=True,
        quick_action_title="Kullanıcıları yönet",
        quick_action_description="Erişimleri ve hesapları gözden geçirin.",
    ),
)

PERMISSION_DEFINITION_BY_KEY = {
    item.key: item for item in PERMISSION_CATALOG
}

ALL_PERMISSION_KEYS = set(PERMISSION_DEFINITION_BY_KEY)


def get_permission_catalog() -> dict[str, list[PermissionCatalogItem | PermissionRouteItem]]:
    return {
        "permissions": list(PERMISSION_CATALOG),
        "routes": list(PERMISSION_ROUTES),
    }


def get_permission_definition(key: str) -> PermissionCatalogItem | None:
    return PERMISSION_DEFINITION_BY_KEY.get(key)


def _append_permission_with_dependencies(
    permission: str,
    result: list[str],
    seen: set[str],
) -> None:
    if not permission or permission in seen:
        return

    seen.add(permission)
    result.append(permission)

    definition = get_permission_definition(permission)
    if not definition:
        return

    for dependency in definition.requires:
        _append_permission_with_dependencies(dependency, result, seen)


def normalize_permissions(values: Iterable[str] | None) -> list[str]:
    if values is None:
        return []

    result: list[str] = []
    seen: set[str] = set()

    for raw in values:
        permission = raw.strip()
        _append_permission_with_dependencies(permission, result, seen)

    return result
