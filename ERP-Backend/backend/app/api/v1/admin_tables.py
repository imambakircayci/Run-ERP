"""Admin destek aracı — tenant belgelerini (başlık + satırlar) incele ve düzelt.

Bir müşteri bir süreçte hata aldığında destek ekibi ilgili şirketin (tenant)
belgelerini bu uçlardan inceleyip gerekirse kayıt düzeltebilir.

Tasarım:
- Tablolar tenant model şemasından dinamik keşfedilir; ana veri (kart) tabloları
  gizlenir.
- Başlık/satır ilişkisi gerçek FK'lardan otomatik kurulur: bir tablo başka bir
  tabloya `ondelete=CASCADE` FK ile bağlıysa o tablonun *satır tablosudur*.
  Bir **belge** = başlık tablosu + ona bağlı tüm satır tabloları.
- İş süreçleri (zincirler) belgeler arası CASCADE-olmayan FK'lardan türetilir;
  elle tanımlı süreç listesi yoktur.
- FK alanları (malzeme/cari/depo/belge…) okunabilir isimlere çözümlenir.
- Tüm uçlar `X-System-API-Key` ile korunur.
"""

from __future__ import annotations

import json
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import Table, delete, false, func, insert, or_, select, text, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

import app.models  # noqa: F401 — tüm modelleri TenantBase.metadata'ya kaydeder
from app.api.deps import require_admin_permission
from app.core.auth import rbac
from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.exceptions import ERPException
from app.core.movement_types import MOVEMENT_BY_CODE
from app.db.base import TenantBase
from app.db.session import get_db_session
from app.models.tenant import Tenant
from app.schemas.common import APIResponse

router = APIRouter()

# Düzenlenemez sistem alanları — her tabloda kilitli.
LOCKED_COLUMNS = {"id", "created_at", "updated_at"}
MAX_PAGE_SIZE = 200

# Tüm tenant tabloları (model metadata'sından).
_ALL_TABLES: dict[str, Table] = dict(TenantBase.metadata.tables)

# ── Sistem tabloları — destek aracında hiç gösterilmez ───────────────────────
# Kiracı kaydı / kullanıcı yönetimi gibi sistem verisi; bu araçla düzenlenmez.
HIDDEN_TABLES: set[str] = {"tenants", "registration_requests", "users"}

# ── Ana veri / "kart" tabloları ──────────────────────────────────────────────
# Cari, malzeme, depo, hesap planı… Belge zincirine girmez ama destek ekranında
# ayrı "Ana Veri / Kartlar" kategorisinde listelenir ve düzenlenebilir.
MASTER_TABLES: set[str] = {
    "material_master", "material_groups", "material_alternatives",
    "material_customers", "material_branch", "material_suppliers",
    "material_import_jobs", "material_branches", "warehouses", "branches",
    "units_of_measure", "unit_of_measure_conversions", "withholding_code_settings",
    "partners", "partner_addresses", "partner_branches",
    "gl_accounts", "gl_account_mappings", "bank_accounts", "cash_journals",
    "cash_journal_currency_lines", "cash_transaction_types",
    "document_number_sequences", "kasa_currency_adaptations",
    "user_bank_codes", "general_bank_codes", "exchange_rates",
    "sales_settings",
}

MASTER_CATEGORY = "Ana Veri / Kartlar"

# ── Belge tür ayrımı (kind) ──────────────────────────────────────────────────
# Bir belge tablosu tek olsa da `kind` alanıyla farklı belge türlerini taşır.
# Buradaki belgeler süreçte tür başına ayrı düğüm + listede tür filtresi alır.
DOCUMENT_KINDS: dict[str, dict[str, Any]] = {
    "purchase_receipt_headers": {
        "column": "kind",
        "variants": [
            {"value": "STANDARD", "label": "Mal Kabul / Fatura"},
            {"value": "RETURN_INV", "label": "Fatura İadesi"},
        ],
    },
}

# Curated tanımı olmayan ama `kind`/`*_kind` alanı olan belgeler için kod → ad.
KIND_VALUE_LABELS: dict[str, str] = {
    "STANDARD": "Standart",
    "RETURN": "İade",
    "RETURN_INV": "Fatura İadesi",
}

# ── Modül sırası ─────────────────────────────────────────────────────────────
MODULE_ORDER = ["Satınalma", "Satış", "Üretim", "Stok", "Finans", "Diğer"]
MODULE_BY_PKG = {
    "procurement": "Satınalma",
    "sales": "Satış",
    "production": "Üretim",
    "inventory": "Stok",
    "finance": "Finans",
}

# ── Tablo etiketi + modülü (yalnızca isimlendirme cilası) ────────────────────
# Süreç zincirleri FK grafiğinden türetilir; burası sadece okunabilir Türkçe ad
# ve doğru modül yerleşimi sağlar. Listede olmayan tablo için ad otomatik
# üretilir, modül model dosya yolundan çıkarılır.
TABLE_META: dict[str, tuple[str, str]] = {
    "purchase_requisition_headers": ("Satınalma Talebi", "Satınalma"),
    "purchase_requisition_lines": ("Talep Satırları", "Satınalma"),
    "purchase_order_headers": ("Satınalma Siparişi", "Satınalma"),
    "purchase_order_lines": ("Sipariş Satırları", "Satınalma"),
    "purchase_receipt_headers": ("Mal Kabul / Fatura", "Satınalma"),
    "purchase_receipt_lines": ("Mal Kabul Satırları", "Satınalma"),
    "sales_order_headers": ("Satış Siparişi", "Satış"),
    "sales_order_lines": ("Sipariş Satırları", "Satış"),
    "sales_stock_reservations": ("Stok Rezervasyonları", "Satış"),
    "sales_delivery_headers": ("Sevkiyat / İrsaliye", "Satış"),
    "sales_delivery_lines": ("Sevkiyat Satırları", "Satış"),
    "sales_invoice_headers": ("Satış Faturası", "Satış"),
    "sales_invoice_lines": ("Fatura Satırları", "Satış"),
    "sales_invoice_delivery_links": ("Fatura-İrsaliye Bağlantıları", "Satış"),
    "bom_headers": ("Ürün Ağacı (Reçete)", "Üretim"),
    "bom_lines": ("Reçete Bileşenleri", "Üretim"),
    "bom_revision_log": ("Reçete Revizyonları", "Üretim"),
    "production_orders": ("Üretim Emri", "Üretim"),
    "production_order_components": ("Üretim Emri Bileşenleri", "Üretim"),
    "production_order_units": ("Üretim Emri Birimleri", "Üretim"),
    "production_confirmations": ("Üretim Teyitleri", "Üretim"),
    "stock_movements": ("Stok Hareketleri", "Stok"),
    "stock_balances": ("Stok Bakiyeleri", "Stok"),
    "material_price_history": ("Malzeme Fiyat Geçmişi", "Stok"),
    "voucher_entry_headers": ("Fiş", "Finans"),
    "voucher_entry_lines": ("Fiş Satırları", "Finans"),
    "checks": ("Çek Hareketleri", "Finans"),
    # Ana veri / kartlar
    "partners": ("Cari Kartı", MASTER_CATEGORY),
    "partner_addresses": ("Cari Adresleri", MASTER_CATEGORY),
    "partner_branches": ("Cari Şubeleri", MASTER_CATEGORY),
    "material_master": ("Malzeme Kartı", MASTER_CATEGORY),
    "material_groups": ("Malzeme Grupları", MASTER_CATEGORY),
    "material_alternatives": ("Alternatif Malzemeler", MASTER_CATEGORY),
    "material_customers": ("Malzeme-Müşteri Bağlantıları", MASTER_CATEGORY),
    "material_suppliers": ("Malzeme-Tedarikçi Bağlantıları", MASTER_CATEGORY),
    "material_branch": ("Malzeme-Şube Bağlantıları", MASTER_CATEGORY),
    "material_branches": ("Malzeme Şube Verileri", MASTER_CATEGORY),
    "material_import_jobs": ("Malzeme İçe Aktarım İşleri", MASTER_CATEGORY),
    "warehouses": ("Depolar", MASTER_CATEGORY),
    "branches": ("Şubeler", MASTER_CATEGORY),
    "units_of_measure": ("Ölçü Birimleri", MASTER_CATEGORY),
    "unit_of_measure_conversions": ("Birim Dönüşümleri", MASTER_CATEGORY),
    "withholding_code_settings": ("Tevkifat Kodu Ayarları", MASTER_CATEGORY),
    "gl_accounts": ("Hesap Planı", MASTER_CATEGORY),
    "gl_account_mappings": ("Hesap Eşlemeleri", MASTER_CATEGORY),
    "bank_accounts": ("Banka Hesapları", MASTER_CATEGORY),
    "cash_journals": ("Kasalar", MASTER_CATEGORY),
    "cash_journal_currency_lines": ("Kasa Döviz Satırları", MASTER_CATEGORY),
    "cash_transaction_types": ("Kasa İşlem Türleri", MASTER_CATEGORY),
    "document_number_sequences": ("Belge Numara Serileri", MASTER_CATEGORY),
    "kasa_currency_adaptations": ("Kasa Döviz Uyarlamaları", MASTER_CATEGORY),
    "user_bank_codes": ("Kullanıcı Banka Kodları", MASTER_CATEGORY),
    "general_bank_codes": ("Genel Banka Kodları", MASTER_CATEGORY),
    "exchange_rates": ("Döviz Kurları", MASTER_CATEGORY),
    "sales_settings": ("Satış Ayarları", MASTER_CATEGORY),
}

# FK referans tablosunun okunabilir etiketinde kullanılacak kolonlar (öncelikli).
LABEL_COLUMN_PRIORITY = [
    "document_no", "order_no", "bom_code", "material_number",
    "code", "name", "legal_name", "full_name", "email", "reference_no",
]

# Sık geçen sütun adlarının Türkçe karşılıkları (destek ekranı kolon başlıkları).
COLUMN_LABELS_TR: dict[str, str] = {
    "id": "Kimlik",
    "created_at": "Oluşturulma",
    "updated_at": "Güncellenme",
    "created_by": "Oluşturan",
    "updated_by": "Güncelleyen",
    "confirmed_by": "Onaylayan",
    "header_id": "Belge",
    "line_no": "Satır no",
    "line_number": "Satır no",
    "line_index": "Satır sırası",
    "line_kind": "Satır türü",
    "line_text": "Satır açıklaması",
    "material_id": "Malzeme",
    "material_name_snapshot": "Malzeme adı (anlık)",
    "material_number_snapshot": "Malzeme no (anlık)",
    "material_type_snapshot": "Malzeme türü (anlık)",
    "component_material_id": "Bileşen malzeme",
    "warehouse_id": "Depo",
    "source_warehouse_id": "Kaynak depo",
    "target_warehouse_id": "Hedef depo",
    "branch_id": "Şube",
    "branch": "Banka şubesi",
    "partner_id": "Cari",
    "partner_role": "Cari rolü",
    "counterparty_partner_id": "Karşı cari",
    "quantity": "Miktar",
    "quantity_open": "Açık miktar",
    "ordered_quantity": "Sipariş miktarı",
    "received_quantity": "Alınan miktar",
    "delivered_quantity": "Teslim miktarı",
    "invoiced_quantity": "Faturalanan miktar",
    "issued_quantity": "Çıkış miktarı",
    "confirmed_quantity": "Onaylanan miktar",
    "planned_quantity": "Planlanan miktar",
    "required_quantity": "Gereken miktar",
    "scrap_quantity": "Fire miktarı",
    "scrap_rate": "Fire oranı",
    "on_hand_quantity": "Eldeki miktar",
    "reserved_quantity": "Rezerve miktar",
    "available_quantity": "Kullanılabilir miktar",
    "last_movement_at": "Son hareket zamanı",
    "unit_price": "Birim fiyat",
    "unit_of_measure_id": "Ölçü birimi",
    "base_unit_id": "Temel ölçü birimi",
    "unit_index": "Birim sırası",
    "base_quantity": "Temel miktar",
    "line_amount": "Satır tutarı",
    "gross_amount": "Brüt tutar",
    "amount": "Tutar",
    "amount_doc": "Tutar (belge)",
    "amount_local": "Tutar (yerel)",
    "tax_base_amount": "Vergi matrahı",
    "taxable_amount": "Matrah",
    "line_discount_amount": "Satır iskonto tutarı",
    "line_discount_percent": "Satır iskonto %",
    "header_discount_type": "Başlık iskonto türü",
    "header_discount_value": "Başlık iskonto değeri",
    "vat_rate": "KDV oranı",
    "vat_rate_percent": "KDV oranı %",
    "additional_tax_rate_percent": "Ek vergi oranı %",
    "otv_rate": "ÖTV oranı",
    "withholding_code": "Tevkifat kodu",
    "tax_code": "Vergi kodu",
    "currency": "Para birimi",
    "currency_code": "Para birimi",
    "document_currency_code": "Belge para birimi",
    "local_currency_code": "Yerel para birimi",
    "exchange_rate": "Döviz kuru",
    "exchange_rate_date": "Kur tarihi",
    "fx_rate": "Döviz kuru",
    "status": "Durum",
    "kind": "Cins",
    "type": "Tür",
    "source_type": "Kaynak türü",
    "order_kind": "Sipariş türü",
    "invoice_kind": "Fatura türü",
    "document_type": "Belge türü",
    "document_no": "Belge no",
    "document_number_10": "Belge no",
    "document_date": "Belge tarihi",
    "document_time": "Belge saati",
    "reference_no": "Referans no",
    "reference_id": "Referans kimliği",
    "reference_type": "Referans türü",
    "note": "Not",
    "notes": "Notlar",
    "description": "Açıklama",
    "description_snapshot": "Açıklama (anlık)",
    "revision_note": "Revizyon notu",
    "code": "Kod",
    "no": "No",
    "name": "Ad",
    "bom_code": "Reçete kodu",
    "order_date": "Sipariş tarihi",
    "order_no": "Sipariş no",
    "delivery_date": "Teslim tarihi",
    "request_date": "Talep tarihi",
    "receipt_date": "Mal kabul tarihi",
    "invoice_date": "Fatura tarihi",
    "issue_date": "Düzenleme tarihi",
    "quote_date": "Teklif tarihi",
    "quote_reference": "Teklif referansı",
    "due_date": "Vade tarihi",
    "maturity_date": "Vade tarihi",
    "target_date": "Hedef tarih",
    "valid_from": "Geçerlilik başlangıcı",
    "valid_to": "Geçerlilik bitişi",
    "posting_date": "Muhasebe tarihi",
    "posting_period": "Muhasebe dönemi",
    "posted_at": "Kayıt zamanı",
    "released_at": "Serbest bırakılma",
    "completed_at": "Tamamlanma",
    "confirmed_at": "Onay zamanı",
    "effective_date": "Geçerlilik tarihi",
    "movement_date": "Hareket tarihi",
    "movement_type": "Hareket türü",
    "reversed_movement_id": "İptal edilen hareket",
    "stock_movement_id": "Stok hareketi",
    "priority": "Öncelik",
    "fiscal_year": "Mali yıl",
    "series_code": "Seri kodu",
    "voucher_type": "Fiş türü",
    "header_text": "Başlık açıklaması",
    "dc_indicator": "Borç/Alacak",
    "ledger": "Defter",
    "account": "Hesap",
    "account_type": "Hesap türü",
    "account_class": "Hesap sınıfı",
    "normal_balance": "Normal bakiye",
    "gl_account_id": "Muhasebe hesabı",
    "gl_account_code": "Muhasebe hesap kodu",
    "cost_center_id": "Masraf merkezi",
    "cash_journal_id": "Kasa",
    "bank_account_id": "Banka hesabı",
    "counter_bank_account_id": "Karşı banka hesabı",
    "bank": "Banka",
    "drawer": "Keşideci",
    "payee": "Lehtar",
    "deposit_bank": "Tahsil bankası",
    "deposit_date": "Tahsile verme tarihi",
    "collected_date": "Tahsil tarihi",
    "endorsed_to": "Ciro edilen",
    "protested": "Protestolu",
    "partial_paid": "Kısmi ödendi",
    "source": "Kaynak",
    "source_module": "Kaynak modül",
    "source_document_id": "Kaynak belge",
    "reversal_of_id": "İptal edilen belge",
    "clearing_status": "Kapama durumu",
    "clearing_date": "Kapama tarihi",
    "clearing_document_id": "Kapama belgesi",
    "open_item_managed": "Açık kalem takipli",
    "entry_kind": "Kayıt türü",
    "moving_average_unit_price": "Hareketli ortalama fiyat",
    "version": "Sürüm",
    "bom_header_id": "Ürün ağacı",
    "bom_header_id_snapshot": "Ürün ağacı (anlık)",
    "production_order_id": "Üretim emri",
    "parent_production_order_id": "Üst üretim emri",
    "root_production_order_id": "Kök üretim emri",
    "production_level": "Üretim seviyesi",
    "barcode_token": "Barkod anahtarı",
    "purchase_order_id": "Satınalma siparişi",
    "purchase_order_line_id": "Satınalma sipariş satırı",
    "purchase_requisition_id": "Satınalma talebi",
    "purchase_requisition_line_id": "Satınalma talebi satırı",
    "linked_purchase_receipt_id": "Bağlı mal kabul",
    "source_purchase_receipt_id": "Kaynak mal kabul",
    "source_purchase_receipt_line_id": "Kaynak mal kabul satırı",
    "sales_order_id": "Satış siparişi",
    "sales_order_line_id": "Satış sipariş satırı",
    "sales_delivery_id": "Sevkiyat",
    "sales_invoice_id": "Satış faturası",
    "source_sales_order_id": "Kaynak satış siparişi",
    "source_sales_order_line_id": "Kaynak satış sipariş satırı",
    "source_invoice_id": "Kaynak fatura",
    "source_invoice_line_id": "Kaynak fatura satırı",
    "parent_line_id": "Üst satır",
    "parent_order_id": "Üst sipariş",
    "supplier_invoice_no": "Tedarikçi fatura no",
    "supplier_invoice_date": "Tedarikçi fatura tarihi",
    "supplier_invoice_unit_price": "Tedarikçi fatura birim fiyatı",
    "supplier_invoice_line_amount": "Tedarikçi fatura satır tutarı",
    "supplier_purchase_invoice_no": "Satınalma fatura no",
    "purchase_invoice_document_no": "Satınalma fatura belge no",
    "contact_person": "İlgili kişi",
    "payment_term_days": "Vade gün",
    "is_critical": "Kritik mi",
    "return_reason": "İade nedeni",
    "barcode_value": "Barkod",
    "driver_name": "Sürücü adı",
    "driver_phone": "Sürücü telefonu",
    "vehicle_plate": "Araç plakası",
    "vehicle_type": "Araç türü",
    "transport_method": "Taşıma şekli",
    "gross_weight_kg": "Brüt ağırlık (kg)",
    "package_count": "Paket adedi",
    "e_invoice_status": "E-fatura durumu",
    "e_invoice_type": "E-fatura türü",
    "e_invoice_uuid": "E-fatura UUID",
}


# ── Genel yardımcılar ────────────────────────────────────────────────────────
def _label_from_name(name: str) -> str:
    return name.replace("_", " ").strip().capitalize()


def _module_map() -> dict[str, str]:
    """Tablo → modül; model sınıfının paket yolundan (app.models.<paket>...)."""
    out: dict[str, str] = {}
    for mapper in TenantBase.registry.mappers:
        local = mapper.local_table
        if local is None or local.name not in _ALL_TABLES:
            continue
        parts = mapper.class_.__module__.split(".")
        pkg = parts[2] if len(parts) > 2 else ""
        out.setdefault(local.name, MODULE_BY_PKG.get(pkg, "Diğer"))
    return out


_FILE_MODULE = _module_map()


def _table_label(key: str) -> str:
    meta = TABLE_META.get(key)
    return meta[0] if meta else _label_from_name(key)


def _table_module(key: str) -> str:
    meta = TABLE_META.get(key)
    if meta:
        return meta[1]
    return _FILE_MODULE.get(key, "Diğer")


# ── FK grafiği introspeksiyonu ───────────────────────────────────────────────
@dataclass(frozen=True)
class _Fk:
    column: str
    target: str
    ondelete: str


def _table_fks(table: Table) -> list[_Fk]:
    out: list[_Fk] = []
    for col in table.columns:
        for fk in col.foreign_keys:
            try:
                target = fk.column.table.name
            except Exception:  # noqa: BLE001 — çözümlenemeyen FK atlanır
                continue
            out.append(_Fk(col.name, target, (fk.ondelete or "").upper()))
    return out


def _first_fk_target(column) -> str | None:
    for fk in column.foreign_keys:
        try:
            return fk.column.table.name
        except Exception:  # noqa: BLE001
            continue
    return None


@dataclass
class _Document:
    """Bir belge = başlık tablosu + ona bağlı satır tabloları."""

    key: str
    label: str
    module: str
    is_master: bool = False
    line_tables: list[tuple[str, str]] = field(default_factory=list)  # (tablo, bağ kolonu)


def _is_master(name: str) -> bool:
    return name in MASTER_TABLES


def _build_model() -> tuple[
    dict[str, _Document], dict[str, str], dict[str, set[str]],
]:
    """Metadata'dan belgeleri, belge eşlemesini ve süreç kenarlarını kurar.

    Hem belgeler (hareket tabloları) hem ana veri kartları belge modeline girer;
    süreç zincirleri yalnızca ana veri olmayan belgeler arasında kurulur.
    """
    visible = [n for n in _ALL_TABLES if n not in HIDDEN_TABLES]

    # Satır tablosu tespiti: `_headers` ile bitmeyen ve başka bir tabloya
    # CASCADE FK ile bağlı tablolar satır tablosudur. Satır ve başlığı aynı
    # "dünyada" olmalı (ikisi de belge ya da ikisi de ana veri) — böylece
    # `stock_movements`→`material_master` gibi CASCADE'ler satır sayılmaz.
    child_of: dict[str, tuple[str, str]] = {}
    for name in visible:
        if name.endswith("_headers"):
            continue
        cascade_targets = [
            fk for fk in _table_fks(_ALL_TABLES[name])
            if fk.ondelete == "CASCADE"
            and fk.target != name
            and fk.target in _ALL_TABLES
            and fk.target not in HIDDEN_TABLES
            and _is_master(fk.target) == _is_master(name)
        ]
        if not cascade_targets:
            continue
        # Mümkünse `_headers` ile biten hedefi (gerçek başlık) tercih et.
        chosen = next(
            (fk for fk in cascade_targets if fk.target.endswith("_headers")),
            cascade_targets[0],
        )
        child_of[name] = (chosen.target, chosen.column)

    headers = [n for n in visible if n not in child_of]
    documents: dict[str, _Document] = {
        h: _Document(h, _table_label(h), _table_module(h), is_master=_is_master(h))
        for h in headers
    }
    for child, (parent, col) in child_of.items():
        if parent in documents:  # yalnızca doğrudan başlık altındaki satırlar
            documents[parent].line_tables.append((child, col))

    # Tablo → ait olduğu belge (başlık) anahtarı.
    doc_of: dict[str, str] = {}
    for key, doc in documents.items():
        doc_of[key] = key
        for ln, _col in doc.line_tables:
            doc_of[ln] = key

    # Süreç kenarları: belge src'nin bir tablosu, başka belge tgt'ye FK ile
    # bağlıysa tgt önce gelir. Ana veri belgeleri zincire girmez.
    txn_headers = [h for h in headers if not _is_master(h)]
    refs_out: dict[str, set[str]] = {h: set() for h in txn_headers}
    for name in visible:
        src_doc = doc_of.get(name)
        if src_doc is None or documents[src_doc].is_master:
            continue
        for fk in _table_fks(_ALL_TABLES[name]):
            tgt_doc = doc_of.get(fk.target)
            if tgt_doc is None or tgt_doc == src_doc or documents[tgt_doc].is_master:
                continue
            refs_out[src_doc].add(tgt_doc)

    return documents, doc_of, refs_out


def _dominant_module(documents: dict[str, _Document], keys: list[str]) -> str:
    counts: dict[str, int] = defaultdict(int)
    for k in keys:
        counts[documents[k].module] += 1

    def _rank(item: tuple[str, int]) -> tuple[int, int]:
        module, count = item
        order = MODULE_ORDER.index(module) if module in MODULE_ORDER else 99
        return (count, -order)

    return max(counts.items(), key=_rank)[0]


def _build_processes(
    documents: dict[str, _Document],
    refs_out: dict[str, set[str]],
) -> list[dict[str, Any]]:
    """Süreç zincirlerini FK grafiğinden türetir (modül içi bağlı bileşenler).

    Modül kısıtı farklı modülleri yapıştırmayı zaten engellediği için tüm
    modül-içi kenarlar bir süreçte birleştirilir. Adım sırası sezgiseldir:
    az referans veren (kaynak) belge başta, çok referans veren (sonuç) belge
    sonda — yön/çevrim sorunlarına dayanıklıdır.
    """
    headers = [h for h in documents if not documents[h].is_master]

    # Modül içi yönsüz komşuluk.
    adj: dict[str, set[str]] = defaultdict(set)
    for src, tgts in refs_out.items():
        for t in tgts:
            if documents[src].module == documents[t].module:
                adj[src].add(t)
                adj[t].add(src)

    # Bağlı bileşenler = süreçler.
    seen: set[str] = set()
    components: list[list[str]] = []
    for h in headers:
        if h in seen:
            continue
        comp: list[str] = []
        stack = [h]
        seen.add(h)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for nb in adj[cur]:
                if nb not in seen:
                    seen.add(nb)
                    stack.append(nb)
        components.append(comp)

    processes: list[dict[str, Any]] = []
    for comp in components:
        comp_set = set(comp)
        out_deg = {c: len((refs_out[c] & comp_set) - {c}) for c in comp}
        in_deg = {c: 0 for c in comp}
        for c in comp:
            for t in refs_out[c]:
                if t in comp_set and t != c:
                    in_deg[t] += 1
        # Kaynak: az dışa-referans + çok içe-referans; sonuç: tersi.
        order = sorted(
            comp,
            key=lambda c: (out_deg[c], -in_deg[c], documents[c].label),
        )
        module = _dominant_module(documents, order)
        first, last = documents[order[0]].label, documents[order[-1]].label
        label = (
            f"{module} · {first}" if len(order) == 1
            else f"{module} · {first} → {last}"
        )
        # Adımlar — `kind` ayrımlı belgeler tür başına ayrı düğüme açılır.
        steps: list[dict[str, Any]] = []
        for key in order:
            spec = DOCUMENT_KINDS.get(key)
            if spec:
                for variant in spec["variants"]:
                    steps.append({
                        "doc_key": key,
                        "label": variant["label"],
                        "module": documents[key].module,
                        "kind_column": spec["column"],
                        "kind_value": variant["value"],
                    })
            else:
                steps.append({
                    "doc_key": key,
                    "label": documents[key].label,
                    "module": documents[key].module,
                    "kind_column": None,
                    "kind_value": None,
                })
        for i, step in enumerate(steps):
            step["role"] = f"{i + 1}. adım"
        processes.append({
            "key": f"proc_{order[0]}",
            "module": module,
            "label": label,
            "steps": steps,
        })

    processes.sort(key=lambda p: (
        MODULE_ORDER.index(p["module"]) if p["module"] in MODULE_ORDER else 99,
        p["label"],
    ))
    return processes


_DOCUMENTS, _DOC_OF, _REFS_OUT = _build_model()
_PROCESSES = _build_processes(_DOCUMENTS, _REFS_OUT)


# ── Tablo erişimi ────────────────────────────────────────────────────────────
def _get_table(table_key: str) -> Table:
    table = _ALL_TABLES.get(table_key)
    if table is None or table_key in HIDDEN_TABLES:
        raise ERPException(status_code=404, detail="Tanımsız tablo anahtarı.")
    return table


def _resolve_document(doc_key: str) -> _Document:
    """Belge döndürür; katalogda yoksa (sınıflandırılmamış tablo) satırsız belge üretir."""
    doc = _DOCUMENTS.get(doc_key)
    if doc is not None:
        return doc
    _get_table(doc_key)  # geçerli, gizli olmayan tablo mu — değilse 404
    return _Document(
        doc_key, _table_label(doc_key), _table_module(doc_key),
        is_master=_is_master(doc_key),
    )


async def _resolve_schema(session: AsyncSession, tenant_id: str) -> str:
    """Tenant id'yi doğrular ve session'ın search_path'ini o şemaya ayarlar."""
    try:
        tid = uuid.UUID(tenant_id)
    except ValueError:
        raise ERPException(status_code=404, detail="Geçersiz şirket kimliği.")
    tenant = (
        await session.execute(select(Tenant).where(Tenant.id == tid))
    ).scalar_one_or_none()
    if tenant is None:
        raise ERPException(status_code=404, detail="Şirket bulunamadı.")
    if not SCHEMA_NAME_PATTERN.match(tenant.schema_name):
        raise ERPException(status_code=400, detail="Şirket şeması doğrulanamadı.")
    await session.execute(text(f'SET search_path TO "{tenant.schema_name}", public'))
    return tenant.schema_name


def _serialize(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    return value


# ── Kolon önceliklendirme ────────────────────────────────────────────────────
_DATE_SUFFIX = ("_date", "_at")
_QTY_HINTS = ("quantity", "amount", "price", "rate", "qty", "weight", "balance")


def _col_priority(name: str) -> int:
    """Düşük = daha önemli; grid'de soldan sıralanır."""
    if name in ("document_no", "document_number_10", "order_no", "code", "no",
                "bom_code", "name", "reference_no"):
        return 10
    # Satır tablolarında belgeye bağlantı: başlık FK'sı ve satır no öne çıkar
    # (header_id okunabilir belge numarasına çözümlenir).
    if name == "header_id":
        return 12
    if name in ("line_no", "line_number", "line_index"):
        return 14
    if name in ("status", "movement_type", "kind", "type", "voucher_type",
                "dc_indicator", "source", "entry_kind", "e_invoice_status",
                "line_kind", "order_kind", "invoice_kind", "source_type",
                "document_type", "account_type"):
        return 20
    if name.endswith(_DATE_SUFFIX) and name not in ("created_at", "updated_at"):
        return 30
    if name in ("material_id", "component_material_id", "partner_id",
                "counterparty_partner_id", "warehouse_id", "gl_account_id",
                "bom_header_id", "production_order_id"):
        return 40
    if any(h in name for h in _QTY_HINTS):
        return 50
    if name in ("id",):
        return 92
    if name in ("created_at", "updated_at"):
        return 95
    if name in ("created_by", "updated_by", "confirmed_by"):
        return 90
    if name.endswith("_id"):
        return 80
    return 60


def _column_meta(table: Table) -> list[dict[str, Any]]:
    cols: list[dict[str, Any]] = []
    for col in table.columns:
        try:
            type_name = col.type.python_type.__name__
        except (NotImplementedError, AttributeError):
            type_name = str(col.type)
        priority = _col_priority(col.name)
        cols.append({
            "name": col.name,
            "label": COLUMN_LABELS_TR.get(col.name, _label_from_name(col.name)),
            "type": type_name,
            "nullable": bool(col.nullable),
            "primary_key": bool(col.primary_key),
            "editable": col.name not in LOCKED_COLUMNS and not col.primary_key,
            "ref": _first_fk_target(col),
            "priority": priority,
            "primary": priority <= 50,
        })
    cols.sort(key=lambda c: (c["priority"], table.columns.keys().index(c["name"])))
    return cols


def _order_column(table: Table):
    for name in ("created_at", "movement_date", "effective_date", "posting_date"):
        if name in table.columns:
            return table.columns[name]
    return list(table.primary_key.columns)[0]


def _line_order_column(table: Table):
    for name in ("line_no", "line_number", "line_index", "unit_index", "created_at"):
        if name in table.columns:
            return table.columns[name]
    return list(table.primary_key.columns)[0]


def _coerce(value: Any, column) -> Any:
    """JSON gövdesinden gelen değeri sütun tipine dönüştür."""
    if value is None:
        return None
    if isinstance(value, str) and value.strip() == "":
        return None
    try:
        py_type = column.type.python_type
    except (NotImplementedError, AttributeError):
        return value
    try:
        if py_type is uuid.UUID:
            return uuid.UUID(str(value))
        if py_type is Decimal:
            return Decimal(str(value))
        if py_type is bool:
            if isinstance(value, bool):
                return value
            return str(value).strip().lower() in ("true", "1", "evet", "yes")
        if py_type is int:
            return int(value)
        if py_type is datetime:
            return datetime.fromisoformat(str(value))
        if py_type is date:
            return date.fromisoformat(str(value))
    except (ValueError, ArithmeticError) as exc:
        raise ERPException(
            status_code=400,
            detail=f"'{column.name}' alanı için geçersiz değer.",
        ) from exc
    return value


# ── FK → okunabilir isim çözümleme ───────────────────────────────────────────
def _label_columns(table: Table) -> list[str]:
    cols = [c for c in LABEL_COLUMN_PRIORITY if c in table.columns]
    return cols[:3]


def _format_ref(ref_table: str, row: dict[str, Any]) -> str:
    if ref_table == "partners":
        code = row.get("code")
        name = row.get("legal_name") or " ".join(
            p for p in (row.get("first_name"), row.get("last_name")) if p
        )
        return " · ".join(p for p in (code, name) if p) or "—"
    if ref_table == "users":
        return row.get("full_name") or row.get("email") or "—"
    parts = [
        str(v)
        for k, v in row.items()
        if k not in ("id", "first_name", "last_name") and v not in (None, "")
    ]
    return " · ".join(parts[:3]) or "—"


async def _fetch_labels(
    session: AsyncSession, ref_table: str, ids: set[uuid.UUID],
) -> dict[str, str]:
    table = _ALL_TABLES.get(ref_table)
    if table is None or not ids:
        return {}
    label_cols = _label_columns(table)
    extra = [c for c in ("first_name", "last_name") if c in table.columns]
    wanted = list(dict.fromkeys(["id", *label_cols, *extra]))
    sel = [table.columns[c] for c in wanted]
    try:
        result = await session.execute(
            select(*sel).where(table.columns["id"].in_(list(ids))),
        )
        mapped = result.mappings().all()
    except Exception:  # noqa: BLE001 — eski şemada tablo/kolon eksik olabilir
        await session.rollback()
        return {}
    return {str(r["id"]): _format_ref(ref_table, dict(r)) for r in mapped}


async def _resolve_lookups(
    session: AsyncSession, table: Table, rows: list[dict[str, Any]],
) -> dict[str, dict[str, str]]:
    """FK kolonları için {kolon: {uuid: 'KOD · İsim'}} sözlüğü üretir."""
    col_ref: dict[str, str] = {}
    for col in table.columns:
        target = _first_fk_target(col)
        if target is not None:
            col_ref[col.name] = target
    if not col_ref or not rows:
        return {}
    ids_by_table: dict[str, set[uuid.UUID]] = defaultdict(set)
    for row in rows:
        for col_name, ref_table in col_ref.items():
            raw = row.get(col_name)
            if not raw:
                continue
            try:
                ids_by_table[ref_table].add(uuid.UUID(str(raw)))
            except (ValueError, AttributeError):
                pass
    labels_by_table = {
        ref_table: await _fetch_labels(session, ref_table, ids)
        for ref_table, ids in ids_by_table.items()
    }
    out: dict[str, dict[str, str]] = {}
    for col_name, ref_table in col_ref.items():
        labels = labels_by_table.get(ref_table)
        if labels:
            out[col_name] = labels
    return out


def _value_labels(table: Table) -> dict[str, dict[str, str]]:
    """Kodlu alanların okunabilir karşılıkları (örn. stok hareket türü)."""
    out: dict[str, dict[str, str]] = {}
    if "movement_type" in table.columns:
        out["movement_type"] = {
            code: d.label_tr for code, d in MOVEMENT_BY_CODE.items()
        }
    return out


def _build_search_clause(table: Table, q: str | None):
    if not q or not q.strip():
        return None
    term = f"%{q.strip().lower()}%"
    conditions = []
    for col in table.columns:
        try:
            is_str = col.type.python_type is str
        except (NotImplementedError, AttributeError):
            is_str = False
        if is_str:
            conditions.append(func.lower(col).like(term))
    return or_(*conditions) if conditions else None


def _kind_column(table: Table, doc_key: str) -> str | None:
    """Belgenin tür ayırıcı kolonu (`kind` / `*_kind`) — yoksa None."""
    spec = DOCUMENT_KINDS.get(doc_key)
    if spec and spec["column"] in table.columns:
        return spec["column"]
    for col in table.columns:
        if col.name == "kind" or col.name.endswith("_kind"):
            return col.name
    return None


async def _kind_filter(
    session: AsyncSession, table: Table, doc_key: str, kind_col: str | None,
) -> dict[str, Any] | None:
    """Liste tür filtresi çipleri: curated varyantlar ya da veriden distinct."""
    if not kind_col:
        return None
    spec = DOCUMENT_KINDS.get(doc_key)
    if spec:
        return {"column": kind_col, "variants": spec["variants"]}
    try:
        result = await session.execute(
            select(table.columns[kind_col]).distinct(),
        )
        values = sorted(str(v) for (v,) in result.all() if v is not None)
    except Exception:  # noqa: BLE001
        await session.rollback()
        return None
    if not values:
        return None
    return {
        "column": kind_col,
        "variants": [
            {"value": v, "label": KIND_VALUE_LABELS.get(v, v)} for v in values
        ],
    }


# ── Uçlar ────────────────────────────────────────────────────────────────────
async def _resolve_fk_filter_ids(
    session: AsyncSession, ref_table_name: str, term: str,
) -> list[uuid.UUID]:
    """FK filtre değeri UUID değilse referans tabloda isimle eşleşen id'ler.

    Örn. satır tablosunda `header_id` alanına 'MAK-2026-000002' yazılınca
    başlık tablosundaki belge numarasından id'ye çözümlenir.
    """
    ref = _ALL_TABLES.get(ref_table_name)
    if ref is None:
        return []
    search_cols = list(dict.fromkeys([
        *_label_columns(ref),
        *(c for c in ("first_name", "last_name") if c in ref.columns),
    ]))
    needle = f"%{term.strip().lower()}%"
    conds = []
    for name in search_cols:
        col = ref.columns[name]
        try:
            if col.type.python_type is str:
                conds.append(func.lower(col).like(needle))
        except (NotImplementedError, AttributeError):
            continue
    if not conds:
        return []
    try:
        result = await session.execute(
            select(ref.columns["id"]).where(or_(*conds)).limit(1000),
        )
        return [row[0] for row in result.all()]
    except Exception:  # noqa: BLE001 — eski şemada kolon eksik olabilir
        await session.rollback()
        return []


@router.get("/catalog", dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_READ))])
async def get_catalog() -> APIResponse:
    """İş süreçleri (FK'dan türetilmiş) + belgeler + kapsanmayan tablolar."""
    documents = []
    for key, doc in _DOCUMENTS.items():
        documents.append({
            "key": key,
            "label": doc.label,
            "module": doc.module,
            "is_master": doc.is_master,
            "line_tables": [
                {"key": ln, "label": _table_label(ln), "link_column": col}
                for ln, col in doc.line_tables
            ],
        })
    module_rank = {m: i for i, m in enumerate([*MODULE_ORDER, MASTER_CATEGORY])}
    documents.sort(key=lambda d: (
        module_rank.get(d["module"], 98), d["label"],
    ))
    covered = set(_DOC_OF)
    orphan_tables = [
        {"key": n, "label": _table_label(n), "module": _table_module(n)}
        for n in _ALL_TABLES
        if n not in HIDDEN_TABLES and n not in covered
    ]
    # SE16N benzeri genel tablo görüntüleyici: her görünür tablo (satır tabloları
    # ve sınıflandırılmamışlar dâhil) düz liste — modül + etikete göre sıralı.
    all_tables = sorted(
        (
            {"key": n, "label": _table_label(n), "module": _table_module(n)}
            for n in _ALL_TABLES
            if n not in HIDDEN_TABLES
        ),
        key=lambda t: (module_rank.get(t["module"], 98), t["label"]),
    )
    modules = [
        m for m in [*MODULE_ORDER, MASTER_CATEGORY]
        if any(t["module"] == m for t in all_tables)
    ]
    return APIResponse(data={
        "processes": _PROCESSES,
        "documents": documents,
        "orphan_tables": orphan_tables,
        "all_tables": all_tables,
        "modules": modules,
    })


@router.get("/tables/{table_key}/columns", dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_READ))])
async def get_table_columns(table_key: str) -> APIResponse:
    """SE16N seçim ekranı için tablo sütun meta verisi (veri çekmeden)."""
    table = _get_table(table_key)
    return APIResponse(data={
        "table": {
            "key": table_key,
            "label": _table_label(table_key),
            "module": _table_module(table_key),
        },
        "primary_key": list(table.primary_key.columns)[0].name,
        "columns": _column_meta(table),
    })


@router.get(
    "/tenants/{tenant_id}/documents/{doc_key}",
    dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_READ))],
)
async def list_documents(
    tenant_id: str,
    doc_key: str,
    q: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    filters: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=MAX_PAGE_SIZE),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Bir tablonun kayıtlarını (sayfalı; metin araması, tür ve sütun filtreli) listeler.

    `filters`: JSON nesnesi ``{"kolon": "değer", …}``. Metin sütunlarında kısmi
    (ILIKE), diğer tiplerde tam eşleşme uygulanır.
    """
    doc = _resolve_document(doc_key)
    table = _ALL_TABLES[doc_key]
    await _resolve_schema(session, tenant_id)

    kind_col = _kind_column(table, doc_key)
    conditions = []
    search = _build_search_clause(table, q)
    if search is not None:
        conditions.append(search)
    if kind_col and kind:
        conditions.append(table.columns[kind_col] == kind)

    if filters:
        try:
            parsed_filters = json.loads(filters)
        except (ValueError, TypeError) as exc:
            raise ERPException(status_code=400, detail="Geçersiz filtre biçimi.") from exc
        if isinstance(parsed_filters, dict):
            for col_name, raw_val in parsed_filters.items():
                if col_name not in table.columns:
                    continue
                if raw_val is None or (isinstance(raw_val, str) and not raw_val.strip()):
                    continue
                fcol = table.columns[col_name]
                try:
                    is_str = fcol.type.python_type is str
                except (NotImplementedError, AttributeError):
                    is_str = False
                ref_table = _first_fk_target(fcol)
                if is_str:
                    term = f"%{str(raw_val).strip().lower()}%"
                    conditions.append(func.lower(fcol).like(term))
                elif ref_table is not None:
                    # FK alanı: değer UUID ise doğrudan; değilse referans
                    # tablodan (belge no / kod / isim) çözümle.
                    text_val = str(raw_val).strip()
                    try:
                        conditions.append(fcol == uuid.UUID(text_val))
                    except ValueError:
                        ids = await _resolve_fk_filter_ids(session, ref_table, text_val)
                        conditions.append(fcol.in_(ids) if ids else false())
                else:
                    conditions.append(fcol == _coerce(raw_val, fcol))

    order_col = _order_column(table)
    rows_stmt = select(table)
    count_stmt = select(func.count()).select_from(table)
    for cond in conditions:
        rows_stmt = rows_stmt.where(cond)
        count_stmt = count_stmt.where(cond)
    rows_stmt = rows_stmt.order_by(order_col.desc()).limit(limit).offset(offset)

    total = int((await session.execute(count_stmt)).scalar_one() or 0)
    result = await session.execute(rows_stmt)
    rows = [
        {k: _serialize(v) for k, v in dict(m).items()}
        for m in result.mappings().all()
    ]
    lookups = await _resolve_lookups(session, table, rows)
    kind_filter = await _kind_filter(session, table, doc_key, kind_col)

    return APIResponse(data={
        "document": {"key": doc_key, "label": doc.label, "module": doc.module},
        "primary_key": list(table.primary_key.columns)[0].name,
        "columns": _column_meta(table),
        "rows": rows,
        "lookups": lookups,
        "value_labels": _value_labels(table),
        "kind_filter": kind_filter,
        "total": total,
        "limit": limit,
        "offset": offset,
        "line_table_count": len(doc.line_tables),
    })


@router.get(
    "/tenants/{tenant_id}/documents/{doc_key}/rows/{row_id}",
    dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_READ))],
)
async def get_document_detail(
    tenant_id: str,
    doc_key: str,
    row_id: str,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Tek bir belgenin tamamı: başlık kaydı + tüm satır tablolarının satırları."""
    doc = _resolve_document(doc_key)
    header_table = _ALL_TABLES[doc_key]
    await _resolve_schema(session, tenant_id)

    pk_col = list(header_table.primary_key.columns)[0]
    try:
        pk_value = _coerce(row_id, pk_col)
    except ERPException:
        raise ERPException(status_code=400, detail="Geçersiz kayıt kimliği.")

    header_row = (
        await session.execute(select(header_table).where(pk_col == pk_value))
    ).mappings().one_or_none()
    if header_row is None:
        raise ERPException(status_code=404, detail="Belge bulunamadı.")
    header_data = {k: _serialize(v) for k, v in dict(header_row).items()}
    header_lookups = await _resolve_lookups(session, header_table, [header_data])

    lines: list[dict[str, Any]] = []
    for line_key, link_col in doc.line_tables:
        line_table = _ALL_TABLES.get(line_key)
        if line_table is None or link_col not in line_table.columns:
            continue
        order_col = _line_order_column(line_table)
        line_stmt = (
            select(line_table)
            .where(line_table.columns[link_col] == pk_value)
            .order_by(order_col.asc())
            .limit(MAX_PAGE_SIZE)
        )
        line_rows = [
            {k: _serialize(v) for k, v in dict(m).items()}
            for m in (await session.execute(line_stmt)).mappings().all()
        ]
        lines.append({
            "table_key": line_key,
            "label": _table_label(line_key),
            "link_column": link_col,
            "primary_key": list(line_table.primary_key.columns)[0].name,
            "columns": _column_meta(line_table),
            "rows": line_rows,
            "lookups": await _resolve_lookups(session, line_table, line_rows),
            "value_labels": _value_labels(line_table),
            "total": len(line_rows),
        })

    return APIResponse(data={
        "document": {"key": doc_key, "label": doc.label, "module": doc.module},
        "header": {
            "table_key": doc_key,
            "primary_key": pk_col.name,
            "columns": _column_meta(header_table),
            "row": header_data,
            "lookups": header_lookups,
            "value_labels": _value_labels(header_table),
        },
        "lines": lines,
    })


@router.get(
    "/tenants/{tenant_id}/lookup/{ref_table}",
    dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_READ))],
)
async def search_lookup(
    tenant_id: str,
    ref_table: str,
    q: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """FK alanı düzenlerken isimle arama yardımı (malzeme, cari, belge…)."""
    # GÜVENLİK (N-1): gizli sistem tabloları (users/tenants/registration_requests) bu serbest
    # metin aramasıyla listelenemez — aksi halde table.read yetkili (read_only dahil) bir admin
    # tenant kullanıcı e-postalarını/adlarını sayabilirdi. FK etiketi çözümü (_fetch_labels)
    # yalnız bilinen id kümesiyle çalıştığından bundan etkilenmez.
    table = _ALL_TABLES.get(ref_table)
    if table is None or ref_table in HIDDEN_TABLES:
        raise ERPException(status_code=404, detail="Tanımsız referans tablosu.")
    await _resolve_schema(session, tenant_id)

    label_cols = _label_columns(table)
    extra = [c for c in ("first_name", "last_name") if c in table.columns]
    search_cols = list(dict.fromkeys([*label_cols, *extra]))
    wanted = list(dict.fromkeys(["id", *label_cols, *extra]))
    sel = [table.columns[c] for c in wanted]
    stmt = select(*sel)
    if q and q.strip():
        term = f"%{q.strip().lower()}%"
        text_conds = []
        for c in search_cols:
            try:
                is_str = table.columns[c].type.python_type is str
            except (NotImplementedError, AttributeError):
                is_str = False
            if is_str:
                text_conds.append(func.lower(table.columns[c]).like(term))
        if text_conds:
            stmt = stmt.where(or_(*text_conds))
    order_cols = [table.columns[c] for c in label_cols] or [table.columns["id"]]
    stmt = stmt.order_by(*order_cols).limit(limit)
    try:
        result = await session.execute(stmt)
        mapped = result.mappings().all()
    except Exception:  # noqa: BLE001
        await session.rollback()
        return APIResponse(data=[])
    return APIResponse(data=[
        {"id": str(r["id"]), "label": _format_ref(ref_table, dict(r))}
        for r in mapped
    ])


@router.put(
    "/tenants/{tenant_id}/tables/{table_key}/rows/{row_id}",
    dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_WRITE))],
)
async def update_table_row(
    tenant_id: str,
    table_key: str,
    row_id: str,
    changes: dict[str, Any] = Body(..., embed=False),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Bir başlık veya satır tablosunda tek satır günceller (sistem alanları kilitli)."""
    table = _get_table(table_key)
    await _resolve_schema(session, tenant_id)

    pk_col = list(table.primary_key.columns)[0]
    try:
        pk_value = _coerce(row_id, pk_col)
    except ERPException:
        raise ERPException(status_code=400, detail="Geçersiz kayıt kimliği.")

    if not isinstance(changes, dict) or not changes:
        raise ERPException(status_code=400, detail="Güncellenecek alan gönderilmedi.")

    values: dict[str, Any] = {}
    for name, raw in changes.items():
        if name not in table.columns:
            raise ERPException(status_code=400, detail=f"Bilinmeyen alan: {name}")
        if name in LOCKED_COLUMNS or table.columns[name].primary_key:
            raise ERPException(status_code=400, detail=f"'{name}' alanı düzenlenemez.")
        values[name] = _coerce(raw, table.columns[name])

    if not values:
        raise ERPException(status_code=400, detail="Güncellenecek alan yok.")

    try:
        result = await session.execute(
            update(table).where(pk_col == pk_value).values(**values),
        )
        if result.rowcount == 0:
            raise ERPException(status_code=404, detail="Kayıt bulunamadı.")
        # Güncel satırı commit'ten ÖNCE oku — commit bağlantıyı havuza
        # döndürünce search_path sıfırlanır ve tenant tablosu görünmez olur.
        updated = (
            await session.execute(select(table).where(pk_col == pk_value))
        ).mappings().one()
        await session.commit()
    except ERPException:
        await session.rollback()
        raise
    except SQLAlchemyError as exc:
        await session.rollback()
        detail = str(getattr(exc, "orig", exc)).strip().splitlines()[0][:300]
        raise ERPException(
            status_code=400,
            detail=f"Veritabanı bu değişikliği reddetti: {detail}",
        ) from exc
    return APIResponse(
        message="Kayıt güncellendi.",
        data={k: _serialize(v) for k, v in dict(updated).items()},
    )


@router.post(
    "/tenants/{tenant_id}/tables/{table_key}/rows",
    dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_WRITE))],
)
async def insert_table_row(
    tenant_id: str,
    table_key: str,
    values: dict[str, Any] = Body(..., embed=False),
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Bir tabloya yeni satır ekler — sistem alanları (id, tarih damgaları) otomatik."""
    table = _get_table(table_key)
    await _resolve_schema(session, tenant_id)

    if not isinstance(values, dict):
        raise ERPException(status_code=400, detail="Geçersiz kayıt verisi.")

    clean: dict[str, Any] = {}
    for name, raw in values.items():
        if name not in table.columns:
            raise ERPException(status_code=400, detail=f"Bilinmeyen alan: {name}")
        if name in LOCKED_COLUMNS:
            continue  # otomatik üretilir
        clean[name] = _coerce(raw, table.columns[name])

    try:
        result = await session.execute(
            insert(table).values(**clean).returning(*table.columns),
        )
        created = result.mappings().one()
        await session.commit()
    except SQLAlchemyError as exc:
        await session.rollback()
        detail = str(getattr(exc, "orig", exc)).strip().splitlines()[0][:300]
        raise ERPException(
            status_code=400,
            detail=f"Veritabanı bu kaydı reddetti: {detail}",
        ) from exc
    return APIResponse(
        message="Kayıt eklendi.",
        data={k: _serialize(v) for k, v in dict(created).items()},
    )


@router.delete(
    "/tenants/{tenant_id}/tables/{table_key}/rows/{row_id}",
    dependencies=[Depends(require_admin_permission(rbac.PERM_TABLE_WRITE))],
)
async def delete_table_row(
    tenant_id: str,
    table_key: str,
    row_id: str,
    session: AsyncSession = Depends(get_db_session),
) -> APIResponse:
    """Bir tablodan tek satır siler."""
    table = _get_table(table_key)
    await _resolve_schema(session, tenant_id)

    pk_col = list(table.primary_key.columns)[0]
    try:
        pk_value = _coerce(row_id, pk_col)
    except ERPException:
        raise ERPException(status_code=400, detail="Geçersiz kayıt kimliği.")

    try:
        result = await session.execute(delete(table).where(pk_col == pk_value))
        if result.rowcount == 0:
            raise ERPException(status_code=404, detail="Kayıt bulunamadı.")
        await session.commit()
    except ERPException:
        await session.rollback()
        raise
    except SQLAlchemyError as exc:
        await session.rollback()
        detail = str(getattr(exc, "orig", exc)).strip().splitlines()[0][:300]
        raise ERPException(
            status_code=400,
            detail=f"Kayıt silinemedi: {detail}",
        ) from exc
    return APIResponse(message="Kayıt silindi.")
