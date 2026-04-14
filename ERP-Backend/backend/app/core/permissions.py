from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

# Dashboard / tenant app permissions. Superusers bypass these checks.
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

# Lisans paketleri: tenant `permission_package_items` satırlarına yukarıdaki PROCUREMENT_* anahtarları
# (özellikle suite + talep/fatura/ihtiyaç + mevcut receipt/order) eklenmezse katalogda menü görünmez.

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
VOUCHER_ENTRY_APPROVE = "dashboard.finance.voucher.approve"
VOUCHER_ENTRY_CANCEL = "dashboard.finance.voucher.cancel"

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
    # Doluysa: bu rotaların en az biri lisans/yetkide varsa menüde göster (required ile birlikte kullanılmaz)
    required_any: tuple[str, ...] | None = None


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
        key=CARI_FIS_LIST,
        label="Cari fiş listesi",
        description="Cari modülünde fiş kayıtları listesini ve sekmesini açar.",
        group="Cari Yönetimi",
        kind="tab",
        assignable=True,
        requires=(CARI_VIEW, VOUCHER_ENTRY_VIEW),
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
        key=WAREHOUSE_VIEW,
        label="Depoları görüntüle",
        description="Depo listesi ve depo seçimli stok ekranları.",
        group="Stok",
        kind="tab",
        assignable=True,
        requires=(MATERIAL_VIEW, STOCK_VIEW),
    ),
    PermissionCatalogItem(
        key=WAREHOUSE_MANAGE,
        label="Depo tanımlarını yönet",
        description="Depo oluşturma, düzenleme ve varsayılan depo atama.",
        group="Stok",
        kind="action",
        assignable=True,
        requires=(STOCK_VIEW,),
    ),
    PermissionCatalogItem(
        key=STOCK_SETTINGS_MANAGE,
        label="Stok tenant ayarları",
        description="Çoklu depo kullanımı gibi tenant stok bayraklarını değiştirir.",
        group="Stok",
        kind="action",
        assignable=True,
        requires=(STOCK_VIEW,),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_RECEIPT_VIEW,
        label="Mal kabul belgelerini görüntüle",
        description="Mal kabul (GR) listesi ve detayı.",
        group="Satınalma",
        kind="screen",
        assignable=True,
        requires=(MATERIAL_VIEW, STOCK_VIEW),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_RECEIPT_CREATE,
        label="Mal kabul taslağı oluştur",
        description="Yeni mal kabul belgesi taslak kaydı.",
        group="Satınalma",
        kind="action",
        assignable=True,
        requires=(PROCUREMENT_RECEIPT_VIEW,),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_RECEIPT_POST,
        label="Mal kabul post (101)",
        description="Mal kabul belgesini post eder; stok 101 ve MAP güncellenir.",
        group="Satınalma",
        kind="action",
        assignable=True,
        requires=(PROCUREMENT_RECEIPT_VIEW, STOCK_POST),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_ORDER_VIEW,
        label="Satınalma siparişlerini görüntüle",
        description="SAS listesi ve detayı.",
        group="Satınalma",
        kind="screen",
        assignable=True,
        requires=(MATERIAL_VIEW,),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_ORDER_CREATE,
        label="Satınalma siparişi oluştur",
        description="Yeni SAS kaydı.",
        group="Satınalma",
        kind="action",
        assignable=True,
        requires=(PROCUREMENT_ORDER_VIEW,),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_SUITE_VIEW,
        label="Satınalma süreçleri (menü)",
        description="Satınalma hub ve placeholder sekmeleri için üst menü görünürlüğü.",
        group="Satınalma",
        kind="screen",
        assignable=True,
        requires=(MATERIAL_VIEW, STOCK_VIEW),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_REQUEST_VIEW,
        label="Satınalma talebi",
        description="Satınalma talebi ekranı (geliştirme aşamasında).",
        group="Satınalma",
        kind="tab",
        assignable=True,
        requires=(PROCUREMENT_SUITE_VIEW,),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_INVOICE_VIEW,
        label="Satınalma fatura girişi",
        description="Satınalma faturası girişi (geliştirme aşamasında).",
        group="Satınalma",
        kind="tab",
        assignable=True,
        requires=(PROCUREMENT_SUITE_VIEW,),
    ),
    PermissionCatalogItem(
        key=PROCUREMENT_REQUIREMENTS_VIEW,
        label="İhtiyaç planlaması",
        description="İhtiyaç / MRP planlama ekranı (geliştirme aşamasında).",
        group="Satınalma",
        kind="tab",
        assignable=True,
        requires=(PROCUREMENT_SUITE_VIEW,),
    ),
    PermissionCatalogItem(
        key=SALES_SUITE_VIEW,
        label="Satış süreçleri (menü)",
        description="Satış hub ve sipariş/teslimat/fatura ekranları için üst menü.",
        group="Satış",
        kind="screen",
        assignable=True,
        requires=(MATERIAL_VIEW, STOCK_VIEW),
    ),
    PermissionCatalogItem(
        key=SALES_QUOTE_VIEW,
        label="Satış teklifi ekranı",
        description="Satış teklifi oluşturma ve listeleme (API ile genişletilecek).",
        group="Satış",
        kind="tab",
        assignable=True,
        requires=(SALES_SUITE_VIEW, MATERIAL_VIEW),
    ),
    PermissionCatalogItem(
        key=SALES_ORDER_VIEW,
        label="Satış siparişlerini görüntüle",
        description="Satış siparişi listesi ve detay.",
        group="Satış",
        kind="screen",
        assignable=True,
        requires=(SALES_SUITE_VIEW, MATERIAL_VIEW),
    ),
    PermissionCatalogItem(
        key=SALES_ORDER_WRITE,
        label="Satış siparişi oluştur / onayla / iptal",
        description="Taslak sipariş, onay (rezerv) ve iptal.",
        group="Satış",
        kind="action",
        assignable=True,
        requires=(SALES_ORDER_VIEW,),
    ),
    PermissionCatalogItem(
        key=SALES_DELIVERY_POST,
        label="Satış teslimat (601)",
        description="İrsaliye ile satış çıkışı ve rezerv tüketimi.",
        group="Satış",
        kind="action",
        assignable=True,
        requires=(SALES_ORDER_VIEW, STOCK_POST),
    ),
    PermissionCatalogItem(
        key=SALES_INVOICE_POST,
        label="Satış faturası (stok kuralları)",
        description="İrsaliye yoksa 601 fatura ile; aksi halde faturalama kaydı.",
        group="Satış",
        kind="action",
        assignable=True,
        requires=(SALES_ORDER_VIEW, STOCK_POST),
    ),
    PermissionCatalogItem(
        key=SALES_SETTINGS_MANAGE,
        label="Satış paket görünüm ayarları",
        description="Sipariş/çıktı/faturada paket bileşenlerinin görünürlüğü.",
        group="Satış",
        kind="action",
        assignable=True,
        requires=(MATERIAL_VIEW,),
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
        key=VOUCHER_ENTRY_VIEW,
        label="Finans yönetimi (ekran)",
        description="KOBİ fiş girişi (voucher-entries) ve finans menüsü; GL/FI muhasebe belgelerinden ayrıdır.",
        group="Finans Yönetimi",
        kind="screen",
        assignable=True,
        requires=(),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_TAB_FIS,
        label="Finans — Fiş girişi sekmesi",
        description="Kasa altında fiş girişi menü ve sayfasını gösterir.",
        group="Finans Yönetimi",
        kind="tab",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_TAB_ADAPTATIONS,
        label="Finans — Kasa uyarlamaları sekmesi",
        description="Kasa para birimi / GL uyarlamaları ekranını gösterir.",
        group="Finans Yönetimi",
        kind="tab",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_TAB_KASA_MASTER,
        label="Finans — Kasa yaratma sekmesi",
        description="Finans menüsünde kasa defteri tanımlama ekranını gösterir (muhasebe tanımı ile birlikte).",
        group="Finans Yönetimi",
        kind="tab",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_TAB_BANK,
        label="Finans — Banka fiş girişi sekmesi",
        description="Banka fiş girişi ekranını menüde gösterir.",
        group="Finans Yönetimi",
        kind="tab",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_TAB_VIRMAN,
        label="Finans — Kasa–Banka virman sekmesi",
        description="Virman fiş ekranını menüde gösterir.",
        group="Finans Yönetimi",
        kind="tab",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_MANAGE,
        label="Finans fiş — taslak kaydet / güncelle",
        description="Taslak fiş oluşturma ve güncelleme.",
        group="Finans Yönetimi",
        kind="action",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_APPROVE,
        label="Finans fiş — onayla",
        description="Taslak fişi onaylama ve belge numarası alma.",
        group="Finans Yönetimi",
        kind="action",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
    ),
    PermissionCatalogItem(
        key=VOUCHER_ENTRY_CANCEL,
        label="Finans fiş — iptal",
        description="Fişi iptal etme.",
        group="Finans Yönetimi",
        kind="action",
        assignable=True,
        requires=(VOUCHER_ENTRY_VIEW,),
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
        id="dashboard-cari-fis-kayitlari",
        href="/dashboard/cari/fis-kayitlari",
        label="Fiş listesi",
        kind="tab",
        required=(CARI_FIS_LIST,),
        icon="file-spreadsheet",
        order=22,
        section_root="/dashboard/cari",
        show_in_quick_actions=True,
        quick_action_title="Cari fiş listesi",
        quick_action_description="Cari fiş kayıtlarını görüntüleyin.",
    ),
    PermissionRouteItem(
        id="dashboard-cari-create",
        href="/dashboard/cari/yeni",
        label="Cari yaratma",
        kind="tab",
        required=(CARI_VIEW, CARI_CREATE),
        icon="user-plus",
        order=23,
        section_root="/dashboard/cari",
        show_in_quick_actions=True,
        quick_action_title="Yeni cari oluştur",
        quick_action_description="Yeni müşteri veya tedarikçi kartı ekleyin.",
    ),
    PermissionRouteItem(
        id="dashboard-cari-fis-yarat",
        href="/dashboard/cari/fis-yarat",
        label="Fiş yaratma",
        kind="tab",
        required=(CARI_VIEW, VOUCHER_ENTRY_VIEW),
        icon="file-spreadsheet",
        order=24,
        section_root="/dashboard/cari",
    ),
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
        id="dashboard-materials-mal-kabul",
        href="/dashboard/materials/mal-kabul",
        label="Mal kabul",
        kind="tab",
        required=(PROCUREMENT_RECEIPT_VIEW,),
        icon="clipboard-list",
        order=32,
        section_root="/dashboard/materials",
    ),
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
        id="dashboard-procurement-request",
        href="/dashboard/procurement/talep",
        label="Satınalma talebi",
        kind="tab",
        required=(PROCUREMENT_REQUEST_VIEW,),
        icon="clipboard-list",
        order=51,
        section_root="/dashboard/procurement",
    ),
    PermissionRouteItem(
        id="dashboard-procurement-orders",
        href="/dashboard/procurement/satin-alma-siparis",
        label="Satınalma siparişi",
        kind="tab",
        required=(PROCUREMENT_ORDER_VIEW,),
        icon="package-plus",
        order=52,
        section_root="/dashboard/procurement",
    ),
    PermissionRouteItem(
        id="dashboard-procurement-receipts",
        href="/dashboard/procurement/mal-kabul",
        label="Mal kabul",
        kind="tab",
        required=(PROCUREMENT_RECEIPT_VIEW,),
        icon="clipboard-list",
        order=53,
        section_root="/dashboard/procurement",
    ),
    PermissionRouteItem(
        id="dashboard-procurement-invoice",
        href="/dashboard/procurement/fatura",
        label="Fatura girişi",
        kind="tab",
        required=(PROCUREMENT_INVOICE_VIEW,),
        icon="clipboard-list",
        order=54,
        section_root="/dashboard/procurement",
    ),
    PermissionRouteItem(
        id="dashboard-procurement-requirements",
        href="/dashboard/procurement/ihtiyac-planlamasi",
        label="İhtiyaç planlaması",
        kind="tab",
        required=(PROCUREMENT_REQUIREMENTS_VIEW,),
        icon="list-ordered",
        order=55,
        section_root="/dashboard/procurement",
    ),
    PermissionRouteItem(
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
    PermissionRouteItem(
        id="dashboard-sales-quote",
        href="/dashboard/sales/teklif",
        label="Satış teklifi",
        kind="tab",
        required=(SALES_QUOTE_VIEW,),
        icon="file-spreadsheet",
        order=57,
        section_root="/dashboard/sales",
    ),
    PermissionRouteItem(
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
    PermissionRouteItem(
        id="dashboard-sales-orders",
        href="/dashboard/sales/siparis",
        label="Satış siparişi",
        kind="tab",
        required=(SALES_ORDER_VIEW,),
        icon="package-plus",
        order=59,
        section_root="/dashboard/sales",
    ),
    PermissionRouteItem(
        id="dashboard-sales-delivery",
        href="/dashboard/sales/teslimat",
        label="Satış teslimatı",
        kind="tab",
        required=(SALES_ORDER_VIEW,),
        icon="truck",
        order=60,
        section_root="/dashboard/sales",
    ),
    PermissionRouteItem(
        id="dashboard-sales-invoice",
        href="/dashboard/sales/fatura",
        label="Satış faturası",
        kind="tab",
        required=(SALES_ORDER_VIEW,),
        icon="file-text",
        order=61,
        section_root="/dashboard/sales",
    ),
    PermissionRouteItem(
        id="dashboard-settings-sales-packages",
        href="/dashboard/settings/satis-paket",
        label="Satış paket görünümü",
        kind="tab",
        required=(SALES_SETTINGS_MANAGE,),
        icon="package",
        order=12,
        section_root="/dashboard/settings",
    ),
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
        id="dashboard-users",
        href="/dashboard/users",
        label="Kullanıcılar",
        kind="screen",
        required=(USERS_VIEW,),
        icon="users",
        order=39,
        show_in_sidebar=False,
        show_in_quick_actions=False,
        quick_action_title="Kullanıcıları yönet",
        quick_action_description="Erişimleri ve hesapları gözden geçirin.",
    ),
    PermissionRouteItem(
        id="dashboard-license-home",
        href="/dashboard/license",
        label="Lisans yönetimi",
        kind="screen",
        required=(USERS_VIEW,),
        icon="key-round",
        order=50,
        section_root="/dashboard/license",
        show_in_sidebar=True,
        end=True,
    ),
    PermissionRouteItem(
        id="dashboard-license-management",
        href="/dashboard/license/management",
        label="Lisans paneli",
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
    PermissionRouteItem(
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
    PermissionRouteItem(
        id="dashboard-finance-kasa-hub",
        href="/dashboard/finance-management/kasa",
        label="Kasa",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="banknote",
        order=48,
        section_root="/dashboard/finance-management",
    ),
    PermissionRouteItem(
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
    PermissionRouteItem(
        id="dashboard-finance-kasa-fis",
        href="/dashboard/fis-giris?context=kasa",
        label="Fiş girişi",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="file-spreadsheet",
        order=50,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    PermissionRouteItem(
        id="dashboard-finance-kasa-fis-listesi",
        href="/dashboard/finance-management/kasa/fis-listesi",
        label="Fiş listesi",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="clipboard-list",
        order=51,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    PermissionRouteItem(
        id="dashboard-finance-kasa-uyarlamalar",
        href="/dashboard/finance-management/kasa/uyarlamalar",
        label="Kasa uyarlamaları",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_ADAPTATIONS),
        icon="table",
        order=52,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    PermissionRouteItem(
        id="dashboard-finance-kasa-tanimlar",
        href="/dashboard/finance-management/kasa/tanimlar",
        label="Kasa yaratma",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW, VOUCHER_ENTRY_TAB_KASA_MASTER, ACCOUNTING_SETUP_MANAGE),
        icon="landmark",
        order=53,
        section_root="/dashboard/finance-management",
        parent_href="/dashboard/finance-management/kasa",
    ),
    PermissionRouteItem(
        id="dashboard-finance-banka-hub",
        href="/dashboard/finance-management/banka",
        label="Banka",
        kind="tab",
        required=(VOUCHER_ENTRY_VIEW,),
        icon="building-2",
        order=54,
        section_root="/dashboard/finance-management",
    ),
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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
    PermissionRouteItem(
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

PERMISSION_DEFINITION_BY_KEY = {
    item.key: item for item in PERMISSION_CATALOG
}

ALL_PERMISSION_KEYS = set(PERMISSION_DEFINITION_BY_KEY)


def get_permission_catalog() -> dict[str, list[PermissionCatalogItem | PermissionRouteItem]]:
    return {
        "permissions": list(PERMISSION_CATALOG),
        "routes": list(PERMISSION_ROUTES),
    }


def get_permission_route_ids() -> set[str]:
    return {item.id for item in PERMISSION_ROUTES}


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

    # Geriye dönük: CARI_FIS_LIST ayrı kalem olmadan önce cari + fiş görüntüleme fiş listesini ima ederdi.
    if CARI_FIS_LIST not in seen and CARI_VIEW in seen and VOUCHER_ENTRY_VIEW in seen:
        _append_permission_with_dependencies(CARI_FIS_LIST, result, seen)

    # Satış siparişi yetkisi olan kullanıcıya teklif sekmesi de açılır (lisansa ayrı kalem eklenmemiş olsa bile).
    if SALES_QUOTE_VIEW not in seen and SALES_ORDER_VIEW in seen:
        _append_permission_with_dependencies(SALES_QUOTE_VIEW, result, seen)

    return result
