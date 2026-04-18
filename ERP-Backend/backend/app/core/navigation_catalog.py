from dataclasses import dataclass
from typing import Literal

"""Uygulama menüsü için rota kataloğu (ekran/izin kontrolü yok; `required` alanları yalnızca meta)."""
DASHBOARD_VIEW = "dashboard.home.view"

CARI_VIEW = "dashboard.cari.view"
CARI_CREATE = "dashboard.cari.create"
CARI_UPDATE = "dashboard.cari.update"
CARI_STATUS = "dashboard.cari.status"
CARI_FIS_LIST = "dashboard.cari.fis_list"

MATERIAL_VIEW = "dashboard.material.view"
MATERIAL_CREATE = "dashboard.material.create"
MATERIAL_UPDATE = "dashboard.material.update"

BOM_VIEW = "dashboard.bom.view"
BOM_CREATE = "dashboard.bom.create"
BOM_UPDATE = "dashboard.bom.update"
BOM_PRODUCE = "dashboard.bom.produce"

STOCK_VIEW = "dashboard.stock.view"
STOCK_POST = "dashboard.stock.post"
STOCK_SETTINGS_MANAGE = "dashboard.stock.settings.manage"

WAREHOUSE_VIEW = "dashboard.warehouse.view"
WAREHOUSE_MANAGE = "dashboard.warehouse.manage"

PROCUREMENT_RECEIPT_VIEW = "dashboard.procurement.receipt.view"
PROCUREMENT_RECEIPT_CREATE = "dashboard.procurement.receipt.create"
PROCUREMENT_RECEIPT_POST = "dashboard.procurement.receipt.post"
PROCUREMENT_ORDER_VIEW = "dashboard.procurement.order.view"
PROCUREMENT_ORDER_CREATE = "dashboard.procurement.order.create"
# Satınalma süreçleri sidebar kökü + placeholder modüller (talep / fatura / ihtiyaç planı)
PROCUREMENT_SUITE_VIEW = "dashboard.procurement.suite.view"
PROCUREMENT_REQUEST_VIEW = "dashboard.procurement.request.view"
PROCUREMENT_INVOICE_VIEW = "dashboard.procurement.invoice.view"
PROCUREMENT_REQUIREMENTS_VIEW = "dashboard.procurement.requirements.view"

# Satış (sipariş, teslimat, fatura, paket görünüm ayarları)
SALES_SUITE_VIEW = "dashboard.sales.suite.view"
SALES_ORDER_VIEW = "dashboard.sales.order.view"
SALES_QUOTE_VIEW = "dashboard.sales.quote.view"
SALES_ORDER_WRITE = "dashboard.sales.order.write"
SALES_DELIVERY_POST = "dashboard.sales.delivery.post"
SALES_INVOICE_POST = "dashboard.sales.invoice.post"
SALES_SETTINGS_MANAGE = "dashboard.sales.settings.manage"

ACCOUNTING_GL_VIEW = "dashboard.accounting.gl.view"
ACCOUNTING_GL_MANAGE = "dashboard.accounting.gl.manage"
ACCOUNTING_FI_VIEW = "dashboard.accounting.fi.view"
ACCOUNTING_FI_POST = "dashboard.accounting.fi.post"
ACCOUNTING_SETUP_MANAGE = "dashboard.accounting.setup.manage"

VOUCHER_ENTRY_VIEW = "dashboard.finance.voucher.view"
VOUCHER_ENTRY_TAB_FIS = "dashboard.finance.voucher.tab.fis"
VOUCHER_ENTRY_TAB_ADAPTATIONS = "dashboard.finance.voucher.tab.adaptations"
VOUCHER_ENTRY_TAB_KASA_MASTER = "dashboard.finance.voucher.tab.kasa_master"
VOUCHER_ENTRY_TAB_BANK = "dashboard.finance.voucher.tab.bank"
VOUCHER_ENTRY_TAB_VIRMAN = "dashboard.finance.voucher.tab.virman"
VOUCHER_ENTRY_MANAGE = "dashboard.finance.voucher.manage"
VOUCHER_ENTRY_CANCEL = "dashboard.finance.voucher.cancel"

@dataclass(frozen=True)
class CatalogRouteItem:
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
    # Doluysa: bu rotaların en az biri yetkide varsa menüde göster (artık kullanılmıyor; flat mod).
    required_any: tuple[str, ...] | None = None


CATALOG_ROUTES: tuple[CatalogRouteItem, ...] = (
    CatalogRouteItem(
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
    CatalogRouteItem(
        id="dashboard-branch-management",
        href="/dashboard/accounting/subeler",
        label="Şube yönetimi",
        kind="screen",
        required=(ACCOUNTING_SETUP_MANAGE,),
        icon="building-2",
        order=18,
        show_in_sidebar=True,
        end=True,
    ),
    CatalogRouteItem(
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
    CatalogRouteItem(
        id="dashboard-security",
        href="/dashboard/security",
        label="Güvenlik",
        kind="screen",
        required=(),
        icon="key-round",
        order=101,
        show_in_sidebar=False,
        end=True,
    ),
    CatalogRouteItem(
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
    CatalogRouteItem(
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
    CatalogRouteItem(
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
    CatalogRouteItem(
        id="dashboard-cari-fis-kayitlari",
        href="/dashboard/cari/fis-kayitlari",
        label="Fiş listesi",
        kind="tab",
        required=(CARI_FIS_LIST,),
        icon="file-spreadsheet",
        order=23,
        section_root="/dashboard/cari",
        show_in_quick_actions=True,
        quick_action_title="Cari fiş listesi",
        quick_action_description="Cari fiş kayıtlarını görüntüleyin.",
    ),
    CatalogRouteItem(
        id="dashboard-cari-fis-yarat",
        href="/dashboard/cari/fis-yarat",
        label="Fiş oluşturma",
        kind="tab",
        required=(CARI_VIEW, VOUCHER_ENTRY_VIEW),
        icon="file-spreadsheet",
        order=24,
        section_root="/dashboard/cari",
    ),
    CatalogRouteItem(
        id="dashboard-cari-edit",
        href="/dashboard/cari/duzenle/[id]",
        label="Cari düzenle",
        kind="tab",
        required=(CARI_VIEW, CARI_UPDATE),
        icon="pencil",
        order=25,
        section_root="/dashboard/cari",
        match_prefix="/dashboard/cari/duzenle/",
    ),
    CatalogRouteItem(
        id="dashboard-cari-view",
        href="/dashboard/cari/goruntule/[id]",
        label="Cari görüntüle",
        kind="tab",
        required=(CARI_VIEW,),
        icon="contact-round",
        order=26,
        section_root="/dashboard/cari",
        match_prefix="/dashboard/cari/goruntule/",
    ),
    CatalogRouteItem(
        id="dashboard-materials-home",
        href="/dashboard/materials",
        label="Malzeme yönetimi",
        kind="screen",
        required=(MATERIAL_VIEW,),
        icon="package",
        order=40,
        section_root="/dashboard/materials",
        show_in_sidebar=True,
        end=True,
    ),
    CatalogRouteItem(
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
    CatalogRouteItem(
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
    CatalogRouteItem(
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
    CatalogRouteItem(
        id="dashboard-materials-groups",
        href="/dashboard/materials/gruplar",
        label="Grup ve birimler",
        kind="tab",
        required=(MATERIAL_VIEW,),
        icon="settings-2",
        order=29,
        section_root="/dashboard/materials",
    ),
    CatalogRouteItem(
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
    CatalogRouteItem(
        id="dashboard-materials-warehouses",
        href="/dashboard/materials/depolar",
        label="Depo yönetimi",
        kind="tab",
        required=(),
        required_any=(MATERIAL_VIEW, STOCK_VIEW),
        icon="warehouse",
        order=31,
        section_root="/dashboard/materials",
    ),
    CatalogRouteItem(
        id="dashboard-materials-mal-kabul",
        href="/dashboard/materials/mal-kabul",
        label="Mal kabul",
        kind="tab",
        required=(PROCUREMENT_RECEIPT_VIEW,),
        icon="clipboard-list",
        order=32,
        section_root="/dashboard/materials",
    ),
    CatalogRouteItem(
        id="dashboard-bom-home",
        href="/dashboard/bom",
        label="Ürün ağacı (BOM)",
        kind="tab",
        required=(BOM_VIEW,),
        icon="layers",
        order=33,
        section_root="/dashboard/materials",
        end=True,
    ),
    CatalogRouteItem(
        id="dashboard-bom-list",
        href="/dashboard/bom/liste",
        label="BOM listesi",
        kind="tab",
        required=(BOM_VIEW,),
        icon="list-ordered",
        order=34,
        section_root="/dashboard/materials",
        parent_href="/dashboard/bom",
    ),
    CatalogRouteItem(
        id="dashboard-bom-new",
        href="/dashboard/bom/yeni",
        label="Yeni BOM",
        kind="tab",
        required=(BOM_VIEW, BOM_CREATE),
        icon="package-plus",
        order=35,
        section_root="/dashboard/materials",
        parent_href="/dashboard/bom",
    ),
    CatalogRouteItem(
        id="dashboard-stock-home",
        href="/dashboard/stock",
        label="Stok",
        kind="tab",
        required=(STOCK_VIEW,),
        icon="warehouse",
        order=36,
        section_root="/dashboard/materials",
        end=True,
    ),
    CatalogRouteItem(
        id="dashboard-stock-balances",
        href="/dashboard/stock/bakiyeler",
        label="Stok bakiyeleri",
        kind="tab",
        required=(STOCK_VIEW,),
        icon="list-ordered",
        order=37,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    CatalogRouteItem(
        id="dashboard-stock-movement-new",
        href="/dashboard/stock/hareket-yeni",
        label="Stok hareketi",
        kind="tab",
        required=(STOCK_VIEW, STOCK_POST),
        icon="package-plus",
        order=38,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    CatalogRouteItem(
        id="dashboard-stock-movements",
        href="/dashboard/stock/hareketler",
        label="Hareket listesi",
        kind="tab",
        required=(STOCK_VIEW,),
        icon="clipboard-list",
        order=39,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    CatalogRouteItem(
        id="dashboard-stock-reset",
        href="/dashboard/stock/sifirlama",
        label="Stok sıfırlama",
        kind="tab",
        required=(STOCK_VIEW, STOCK_POST),
        icon="rotate-ccw",
        order=40,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    CatalogRouteItem(
        id="dashboard-stock-transfer",
        href="/dashboard/stock/transfer",
        label="Malzeme transferi",
        kind="tab",
        required=(STOCK_VIEW, STOCK_POST),
        icon="arrow-left-right",
        order=41,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    CatalogRouteItem(
        id="dashboard-stock-warehouse-transfer",
        href="/dashboard/stock/depo-transfer",
        label="Depolar arası transfer",
        kind="tab",
        required=(STOCK_VIEW, STOCK_POST),
        icon="layers",
        order=42,
        section_root="/dashboard/materials",
        parent_href="/dashboard/stock",
    ),
    CatalogRouteItem(
        id="dashboard-procurement-suite-home",
        href="/dashboard/procurement",
        label="Satınalma süreçleri",
        kind="screen",
        required=(PROCUREMENT_SUITE_VIEW,),
        icon="shopping-cart",
        order=50,
        section_root="/dashboard/procurement",
        show_in_sidebar=True,
        end=True,
    ),
    CatalogRouteItem(
        id="dashboard-procurement-request",
        href="/dashboard/procurement/talep",
        label="Satınalma talebi",
        kind="tab",
        required=(PROCUREMENT_REQUEST_VIEW,),
        icon="clipboard-list",
        order=51,
        section_root="/dashboard/procurement",
    ),
    CatalogRouteItem(
        id="dashboard-procurement-orders",
        href="/dashboard/procurement/satin-alma-siparis",
        label="Satınalma siparişi",
        kind="tab",
        required=(PROCUREMENT_ORDER_VIEW,),
        icon="package-plus",
        order=52,
        section_root="/dashboard/procurement",
    ),
    CatalogRouteItem(
        id="dashboard-procurement-receipts",
        href="/dashboard/procurement/mal-kabul",
        label="Mal kabul",
        kind="tab",
        required=(PROCUREMENT_RECEIPT_VIEW,),
        icon="clipboard-list",
        order=53,
        section_root="/dashboard/procurement",
    ),
    CatalogRouteItem(
        id="dashboard-procurement-invoice",
        href="/dashboard/procurement/fatura",
        label="Fatura girişi",
        kind="tab",
        required=(PROCUREMENT_INVOICE_VIEW,),
        icon="clipboard-list",
        order=54,
        section_root="/dashboard/procurement",
    ),
    CatalogRouteItem(
        id="dashboard-procurement-requirements",
        href="/dashboard/procurement/ihtiyac-planlamasi",
        label="İhtiyaç planlaması",
        kind="tab",
        required=(PROCUREMENT_REQUIREMENTS_VIEW,),
        icon="list-ordered",
        order=55,
        section_root="/dashboard/procurement",
    ),
    CatalogRouteItem(
        id="dashboard-sales-suite-home",
        href="/dashboard/sales",
        label="Satış süreçleri",
        kind="screen",
        required=(SALES_SUITE_VIEW,),
        icon="store",
        order=56,
        section_root="/dashboard/sales",
        show_in_sidebar=True,
        end=True,
    ),
    CatalogRouteItem(
        id="dashboard-sales-quote",
        href="/dashboard/sales/teklif",
        label="Satış teklifi",
        kind="tab",
        required=(SALES_QUOTE_VIEW,),
        icon="file-spreadsheet",
        order=57,
        section_root="/dashboard/sales",
    ),
    CatalogRouteItem(
        id="dashboard-sales-quote-list",
        href="/dashboard/sales/teklif-listesi",
        label="Teklif listesi",
        kind="tab",
        required=(SALES_QUOTE_VIEW,),
        icon="list-ordered",
        order=58,
        section_root="/dashboard/sales",
        parent_href="/dashboard/sales/teklif",
    ),
    CatalogRouteItem(
        id="dashboard-sales-orders",
        href="/dashboard/sales/siparis",
        label="Satış siparişi",
        kind="tab",
        required=(SALES_ORDER_VIEW,),
        icon="package-plus",
        order=59,
        section_root="/dashboard/sales",
    ),
    CatalogRouteItem(
        id="dashboard-sales-delivery",
        href="/dashboard/sales/teslimat",
        label="Satış teslimatı",
        kind="tab",
        required=(SALES_ORDER_VIEW,),
        icon="truck",
        order=60,
        section_root="/dashboard/sales",
    ),
    CatalogRouteItem(
        id="dashboard-sales-invoice",
        href="/dashboard/sales/fatura",
        label="Satış faturası",
        kind="tab",
        required=(SALES_ORDER_VIEW,),
        icon="file-text",
        order=61,
        section_root="/dashboard/sales",
    ),
    CatalogRouteItem(
        id="dashboard-settings-sales-packages",
        href="/dashboard/settings/satis-paket",
        label="Satış paket görünümü",
        kind="tab",
        required=(SALES_SETTINGS_MANAGE,),
        icon="package",
        order=12,
        section_root="/dashboard/settings",
    ),
    CatalogRouteItem(
        id="dashboard-accounting-home",
        href="/dashboard/accounting",
        label="Muhasebe",
        kind="screen",
        required=(ACCOUNTING_GL_VIEW,),
        icon="layout-dashboard",
        order=60,
        section_root="/dashboard/accounting",
        show_in_sidebar=True,
        end=True,
    ),
    CatalogRouteItem(
        id="dashboard-accounting-gl",
        href="/dashboard/accounting/hesap-plani",
        label="Hesap planı",
        kind="tab",
        required=(ACCOUNTING_GL_VIEW,),
        icon="list-ordered",
        order=61,
        section_root="/dashboard/accounting",
        parent_href="/dashboard/accounting",
    ),
    CatalogRouteItem(
        id="dashboard-accounting-fi",
        href="/dashboard/accounting/belgeler",
        label="Muhasebe belgeleri",
        kind="tab",
        required=(ACCOUNTING_FI_VIEW,),
        icon="clipboard-list",
        order=62,
        section_root="/dashboard/accounting",
        parent_href="/dashboard/accounting",
    ),
    CatalogRouteItem(
        id="dashboard-accounting-setup",
        href="/dashboard/accounting/tanimlar",
        label="Tanımlar (şube, kasa, banka)",
        kind="tab",
        required=(ACCOUNTING_SETUP_MANAGE,),
        icon="settings-2",
        order=63,
        section_root="/dashboard/accounting",
        parent_href="/dashboard/accounting",
    ),
    CatalogRouteItem(
        id="dashboard-accounting-branches",
        href="/dashboard/accounting/subeler",
        label="Şube yönetimi",
        kind="tab",
        required=(ACCOUNTING_SETUP_MANAGE,),
        icon="building-2",
        order=64,
        section_root="/dashboard/accounting",
        parent_href="/dashboard/accounting",
        show_in_sidebar=False,
    ),
    CatalogRouteItem(
        id="dashboard-finance-management",
        href="/dashboard/finance-management",
        label="Finans yönetimi",
        kind="screen",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="wallet",
        order=30,
        section_root="/dashboard/finance-management",
        show_in_sidebar=True,
        end=True,
    ),
    CatalogRouteItem(
        id="dashboard-finance-kasa-hub",
        href="/dashboard/finance-management/kasa",
        label="Kasa",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="banknote",
        order=48,
        section_root="/dashboard/finance-management",
    ),
    CatalogRouteItem(
        id="dashboard-finance-kasa-hesaplar",
        href="/dashboard/finance-management/kasa/liste",
        label="Kasa hesapları",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, ACCOUNTING_GL_VIEW),
        icon="list",
        order=49,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    CatalogRouteItem(
        id="dashboard-finance-kasa-tanimlar",
        href="/dashboard/finance-management/kasa/tanimlar",
        label="Kasa yarat",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_KASA_MASTER, ACCOUNTING_SETUP_MANAGE),
        icon="landmark",
        order=50,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    CatalogRouteItem(
        id="dashboard-finance-kasa-uyarlamalar",
        href="/dashboard/finance-management/uyarlamalar/kasa",
        label="Kasa uyarlamaları",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_ADAPTATIONS),
        icon="table",
        order=51,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    CatalogRouteItem(
        id="dashboard-finance-kasa-fis-listesi",
        href="/dashboard/finance-management/kasa/fis-listesi",
        label="Fiş listesi",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="clipboard-list",
        order=52,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    CatalogRouteItem(
        id="dashboard-finance-kasa-fis",
        href="/dashboard/fis-giris?context=kasa",
        label="Fiş girişi",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="file-spreadsheet",
        order=53,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    CatalogRouteItem(
        id="dashboard-finance-banka-hub",
        href="/dashboard/finance-management/banka",
        label="Banka",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="building-2",
        order=54,
        section_root="/dashboard/finance-management",
    ),
    CatalogRouteItem(
        id="dashboard-finance-banka-hesaplar",
        href="/dashboard/finance-management/banka/liste",
        label="Banka hesapları",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, ACCOUNTING_GL_VIEW),
        icon="list",
        order=55,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/banka",
    ),
    CatalogRouteItem(
        id="dashboard-finance-banka-kayit",
        href="/dashboard/finance-management/banka/kayit",
        label="Fiş girişi",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_BANK),
        icon="file-input",
        order=56,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/banka",
    ),
    CatalogRouteItem(
        id="dashboard-finance-banka-fis-listesi",
        href="/dashboard/finance-management/banka/fis-listesi",
        label="Fiş listesi",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="clipboard-list",
        order=57,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/banka",
    ),
    CatalogRouteItem(
        id="dashboard-finance-banka-uyarlamalar",
        href="/dashboard/finance-management/banka/uyarlamalar",
        label="Banka uyarlamaları",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_ADAPTATIONS),
        icon="table",
        order=58,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/banka",
    ),
    CatalogRouteItem(
        id="dashboard-finance-virman",
        href="/dashboard/finance-management/virman",
        label="Kasa–Banka virman",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_VIRMAN),
        icon="arrow-left-right",
        order=59,
        section_root="/dashboard/finance-management",
    ),
)

def get_navigation_catalog() -> dict[str, list]:
    """Menü API: yalnızca rota listesi (kullanıcı izin ataması yok)."""
    return {
        "routes": list(CATALOG_ROUTES),
    }


def get_all_route_ids() -> set[str]:
    return {item.id for item in CATALOG_ROUTES}
