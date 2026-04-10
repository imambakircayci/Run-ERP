from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

# Dashboard / tenant app permissions. Superusers bypass these checks.
DASHBOARD_VIEW = "dashboard.home.view"

CARI_VIEW = "dashboard.cari.view"
CARI_CREATE = "dashboard.cari.create"
CARI_UPDATE = "dashboard.cari.update"
CARI_STATUS = "dashboard.cari.status"

MATERIAL_VIEW = "dashboard.material.view"
MATERIAL_CREATE = "dashboard.material.create"
MATERIAL_UPDATE = "dashboard.material.update"

BOM_VIEW = "dashboard.bom.view"
BOM_CREATE = "dashboard.bom.create"
BOM_UPDATE = "dashboard.bom.update"
BOM_PRODUCE = "dashboard.bom.produce"

STOCK_VIEW = "dashboard.stock.view"
STOCK_POST = "dashboard.stock.post"

ACCOUNTING_GL_VIEW = "dashboard.accounting.gl.view"
ACCOUNTING_GL_MANAGE = "dashboard.accounting.gl.manage"
ACCOUNTING_FI_VIEW = "dashboard.accounting.fi.view"
ACCOUNTING_FI_POST = "dashboard.accounting.fi.post"
ACCOUNTING_SETUP_MANAGE = "dashboard.accounting.setup.manage"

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
    # Alt menü: href bu değere eşit olan üst satırın altında (örn. parent_href="/dashboard/bom")
    parent_href: str | None = None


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
        key=MATERIAL_VIEW,
        label="Malzeme modülünü görüntüle",
        description="Malzeme listesi, birim ve grup tanımlarını görüntüler.",
        group="Malzeme Yönetimi",
        kind="screen",
        assignable=True,
    ),
    PermissionCatalogItem(
        key=MATERIAL_CREATE,
        label="Malzeme ve referans veri oluştur",
        description="Yeni malzeme, birim, grup ve dönüşüm kaydı oluşturur.",
        group="Malzeme Yönetimi",
        kind="tab",
        assignable=True,
        requires=(MATERIAL_VIEW,),
    ),
    PermissionCatalogItem(
        key=MATERIAL_UPDATE,
        label="Malzeme ve referans veri güncelle",
        description="Malzeme, birim, grup ve dönüşüm kayıtlarını günceller.",
        group="Malzeme Yönetimi",
        kind="action",
        assignable=True,
        requires=(MATERIAL_VIEW,),
    ),
    PermissionCatalogItem(
        key=BOM_VIEW,
        label="Ürün ağacı (BOM) görüntüle",
        description="BOM listesi ve detayını görüntüler.",
        group="Üretim / BOM",
        kind="screen",
        assignable=True,
        requires=(MATERIAL_VIEW,),
    ),
    PermissionCatalogItem(
        key=BOM_CREATE,
        label="BOM oluştur",
        description="Yeni ürün ağacı kaydı oluşturur.",
        group="Üretim / BOM",
        kind="action",
        assignable=True,
        requires=(BOM_VIEW, MATERIAL_CREATE),
    ),
    PermissionCatalogItem(
        key=BOM_UPDATE,
        label="BOM güncelle",
        description="BOM başlık ve satırlarını düzenler; etkinleştir/pasifleştir.",
        group="Üretim / BOM",
        kind="action",
        assignable=True,
        requires=(BOM_VIEW, MATERIAL_UPDATE),
    ),
    PermissionCatalogItem(
        key=BOM_PRODUCE,
        label="BOM üretim",
        description="BOM üzerinden üretim emri ve stok hareketi (261/131) oluşturur.",
        group="Üretim / BOM",
        kind="action",
        assignable=True,
        requires=(BOM_VIEW, STOCK_POST),
    ),
    PermissionCatalogItem(
        key=STOCK_VIEW,
        label="Stok görüntüle",
        description="Stok bakiyesi ve hareket geçmişini görüntüler.",
        group="Stok",
        kind="screen",
        assignable=True,
        requires=(MATERIAL_VIEW,),
    ),
    PermissionCatalogItem(
        key=STOCK_POST,
        label="Stok hareketi oluştur",
        description="Manuel veya belgeye bağlı stok giriş/çıkışı (SAP hareket türleri).",
        group="Stok",
        kind="action",
        assignable=True,
        requires=(STOCK_VIEW,),
    ),
    PermissionCatalogItem(
        key=ACCOUNTING_GL_VIEW,
        label="Hesap planını görüntüle",
        description="GL hesap listesi ve eşlemeleri görüntüler.",
        group="Muhasebe",
        kind="screen",
        assignable=True,
    ),
    PermissionCatalogItem(
        key=ACCOUNTING_GL_MANAGE,
        label="Hesap planı yönet",
        description="Hesap oluşturma, içe aktarma ve hesap eşlemesi tanımlama.",
        group="Muhasebe",
        kind="action",
        assignable=True,
        requires=(ACCOUNTING_GL_VIEW,),
    ),
    PermissionCatalogItem(
        key=ACCOUNTING_FI_VIEW,
        label="Muhasebe belgelerini görüntüle",
        description="FI belge ve satırlarını listeler.",
        group="Muhasebe",
        kind="screen",
        assignable=True,
        requires=(ACCOUNTING_GL_VIEW,),
    ),
    PermissionCatalogItem(
        key=ACCOUNTING_FI_POST,
        label="Muhasebe post işlemleri",
        description="Taslak fiş, post, ters kayıt ve kasa/banka/cari post uçları.",
        group="Muhasebe",
        kind="action",
        assignable=True,
        requires=(ACCOUNTING_FI_VIEW,),
    ),
    PermissionCatalogItem(
        key=ACCOUNTING_SETUP_MANAGE,
        label="Muhasebe tanımları (şube, kasa, banka)",
        description="Şube, banka hesabı ve kasa defteri oluşturur.",
        group="Muhasebe",
        kind="action",
        assignable=True,
        requires=(ACCOUNTING_GL_VIEW,),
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
        id="dashboard-settings",
        href="/dashboard/settings",
        label="Ayarlar",
        kind="screen",
        required=(),
        icon="settings",
        order=100,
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
        id="dashboard-materials-home",
        href="/dashboard/materials",
        label="Malzeme yönetimi",
        kind="screen",
        required=(MATERIAL_VIEW,),
        icon="package",
        order=25,
        section_root="/dashboard/materials",
        show_in_sidebar=True,
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-materials-list",
        href="/dashboard/materials/liste",
        label="Malzeme listesi",
        kind="tab",
        required=(MATERIAL_VIEW,),
        icon="list-ordered",
        order=26,
        section_root="/dashboard/materials",
        show_in_quick_actions=True,
        quick_action_title="Malzeme listesi",
        quick_action_description="Tüm malzemeleri görüntüleyin.",
    ),
    PermissionRouteItem(
        id="dashboard-materials-create",
        href="/dashboard/materials/yeni",
        label="Yeni malzeme",
        kind="tab",
        required=(MATERIAL_VIEW, MATERIAL_CREATE),
        icon="package-plus",
        order=27,
        section_root="/dashboard/materials",
        show_in_quick_actions=True,
        quick_action_title="Yeni malzeme",
        quick_action_description="Malzeme kartı oluşturun.",
    ),
    PermissionRouteItem(
        id="dashboard-materials-edit",
        href="/dashboard/materials/duzenle/[id]",
        label="Malzeme düzenle",
        kind="tab",
        required=(MATERIAL_VIEW,),
        icon="pencil",
        order=28,
        section_root="/dashboard/materials",
        match_prefix="/dashboard/materials/duzenle/",
    ),
    PermissionRouteItem(
        id="dashboard-materials-groups",
        href="/dashboard/materials/gruplar",
        label="Grup ve birimler",
        kind="tab",
        required=(MATERIAL_VIEW,),
        icon="settings-2",
        order=29,
        section_root="/dashboard/materials",
    ),
    PermissionRouteItem(
        id="dashboard-materials-packages",
        href="/dashboard/materials/paketler",
        label="Paket / Set Malzeme",
        kind="tab",
        required=(MATERIAL_VIEW,),
        icon="package",
        order=30,
        section_root="/dashboard/materials",
        show_in_quick_actions=True,
        quick_action_title="Paket / Set Malzeme",
        quick_action_description="Dinamik ve statik paket malzemeleri yönetin.",
    ),
    PermissionRouteItem(
        id="dashboard-bom-home",
        href="/dashboard/bom",
        label="Ürün ağacı (BOM)",
        kind="tab",
        required=(BOM_VIEW,),
        icon="layers",
        order=31,
        section_root="/dashboard/materials",
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-bom-list",
        href="/dashboard/bom/liste",
        label="BOM listesi",
        kind="tab",
        required=(BOM_VIEW,),
        icon="list-ordered",
        order=32,
        section_root="/dashboard/materials",
        parent_href="/dashboard/bom",
    ),
    PermissionRouteItem(
        id="dashboard-bom-new",
        href="/dashboard/bom/yeni",
        label="Yeni BOM",
        kind="tab",
        required=(BOM_VIEW, BOM_CREATE),
        icon="package-plus",
        order=33,
        section_root="/dashboard/materials",
        parent_href="/dashboard/bom",
    ),
    PermissionRouteItem(
        id="dashboard-stock-home",
        href="/dashboard/stock",
        label="Stok",
        kind="tab",
        required=(STOCK_VIEW,),
        icon="warehouse",
        order=34,
        section_root="/dashboard/materials",
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-stock-balances",
        href="/dashboard/stock/bakiyeler",
        label="Stok bakiyeleri",
        kind="tab",
        required=(STOCK_VIEW,),
        icon="list-ordered",
        order=34,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    PermissionRouteItem(
        id="dashboard-stock-movement-new",
        href="/dashboard/stock/hareket-yeni",
        label="Stok hareketi",
        kind="tab",
        required=(STOCK_VIEW, STOCK_POST),
        icon="package-plus",
        order=35,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    PermissionRouteItem(
        id="dashboard-stock-movements",
        href="/dashboard/stock/hareketler",
        label="Hareket listesi",
        kind="tab",
        required=(STOCK_VIEW,),
        icon="clipboard-list",
        order=36,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    PermissionRouteItem(
        id="dashboard-stock-reset",
        href="/dashboard/stock/sifirlama",
        label="Stok sıfırlama",
        kind="tab",
        required=(STOCK_VIEW, STOCK_POST),
        icon="rotate-ccw",
        order=37,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    PermissionRouteItem(
        id="dashboard-stock-transfer",
        href="/dashboard/stock/transfer",
        label="Malzeme transferi",
        kind="tab",
        required=(STOCK_VIEW, STOCK_POST),
        icon="arrow-left-right",
        order=38,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    PermissionRouteItem(
        id="dashboard-users",
        href="/dashboard/users",
        label="Kullanıcılar",
        kind="screen",
        required=(USERS_VIEW,),
        icon="users",
        order=39,
        show_in_sidebar=True,
        show_in_quick_actions=True,
        quick_action_title="Kullanıcıları yönet",
        quick_action_description="Erişimleri ve hesapları gözden geçirin.",
    ),
    PermissionRouteItem(
        id="dashboard-license-home",
        href="/dashboard/license",
        label="Lisans",
        kind="screen",
        required=(USERS_VIEW,),
        icon="key-round",
        order=40,
        section_root="/dashboard/license",
        show_in_sidebar=True,
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-license-management",
        href="/dashboard/license/management",
        label="Lisans yönetimi",
        kind="tab",
        required=(USERS_VIEW,),
        icon="layout-dashboard",
        order=41,
        section_root="/dashboard/license",
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-license-history",
        href="/dashboard/license/management/history",
        label="Lisans geçmişi",
        kind="tab",
        required=(USERS_VIEW,),
        icon="history",
        order=42,
        section_root="/dashboard/license",
        parent_href="/dashboard/license/management",
    ),
    PermissionRouteItem(
        id="dashboard-license-payments",
        href="/dashboard/license/management/payments",
        label="Ödeme geçmişi",
        kind="tab",
        required=(USERS_VIEW,),
        icon="clipboard-list",
        order=43,
        section_root="/dashboard/license",
        parent_href="/dashboard/license/management",
    ),
    PermissionRouteItem(
        id="dashboard-license-users",
        href="/dashboard/license/users",
        label="Kullanıcı yönetimi",
        kind="tab",
        required=(USERS_VIEW,),
        icon="users",
        order=44,
        section_root="/dashboard/license",
        show_in_quick_actions=True,
        quick_action_title="Kullanıcıları yönet",
        quick_action_description="Paket kapsamında erişimleri atayın.",
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-license-users-create",
        href="/dashboard/license/users/create",
        label="Kullanıcı oluştur",
        kind="tab",
        required=(USERS_VIEW, USERS_CREATE),
        icon="user-plus",
        order=45,
        section_root="/dashboard/license",
        parent_href="/dashboard/license/users",
    ),
    PermissionRouteItem(
        id="dashboard-license-users-permissions",
        href="/dashboard/license/users/permissions",
        label="Kullanıcılar ve yetkiler",
        kind="tab",
        required=(USERS_VIEW, USERS_UPDATE),
        icon="settings-2",
        order=46,
        section_root="/dashboard/license",
        parent_href="/dashboard/license/users",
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
