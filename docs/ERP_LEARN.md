# ERP Learn — Run ERP Proje Rehberi

> **Otomatik üretilen referans doküman.** Bu dosya günde bir kez zamanlanmış bir
> ajan tarafından taranıp güncellenir. Run ERP projesi hakkındaki tüm sorular bu
> doküman üzerinden yanıtlanır.
>
> **Son tarama:** 2026-05-18
> **Repo:** https://github.com/imambakircayci/Run-ERP

---

## 1. Genel Yapı

Run ERP — Türkiye'deki KOBİ'ler için kurumsal seviye bir ERP sistemi. **Monorepo**:

- **`ERP-Backend/backend/`** — FastAPI + SQLAlchemy 2.0 (async) + PostgreSQL + Redis + Alembic
- **`ERP-Frontend/`** — Next.js 16.2.1 + React 19 + TypeScript

`docker-compose.yml` (proje adı `runerp`) beş servis çalıştırır: `db` (PostgreSQL 15-alpine),
`redis` (Redis 8-alpine), `backend` (8000), `frontend` (3000), `nginx` (8080, ters proxy).

---

## 2. Backend Mimarisi

Katmanlı: `models/` (ORM) → `schemas/` (Pydantic v2) → `services/` (iş mantığı) →
`api/v1/` (endpointler). Ek olarak `repositories/`, `middlewares/`, `workers/`, `core/`, `db/`.

### 2.1 API Endpoint Dosyaları (`app/api/v1/` — 36 dosya, 38 router)

| Dosya | Prefix | Açıklama |
|---|---|---|
| `health.py` | — | Sistem sağlık kontrolü |
| `auth.py` | /auth | Login, logout, token yenileme |
| `admin.py` | /admin | Süper yönetici işlemleri |
| `registrations.py` | /registrations | Yeni şirket/tenant kayıt talepleri |
| `tenants.py` | /tenants | Tenant yönetimi (sistem API key ile) |
| `users.py` | /users | Kullanıcı CRUD, şifre, e-posta doğrulama |
| `authorization.py` | /authorization | Navigasyon kataloğu, ekran hakları |
| `partners.py` | /partners | Cari kart CRUD (müşteri/tedarikçi/personel) |
| `material_groups.py` | /material-groups | Malzeme grupları |
| `units_of_measure.py` | /units-of-measure | Ölçü birimleri |
| `uom_conversions.py` | /uom-conversions | Birim dönüşüm oranları |
| `material_suppliers.py` | /materials | Malzeme–tedarikçi ilişkileri |
| `materials.py` | /materials | Malzeme ana verisi, resim, toplu aktarım |
| `bom.py` | /bom | Ürün ağacı (BOM) başlık/satır |
| `checks.py` | /checks | Çek yönetimi (alınan/verilen) |
| `production_orders.py` | /production | Üretim emirleri, barkod, toplu teyit |
| `stock.py` | /stock | Stok bakiyeleri, hareketler, transfer |
| `exchange_rates.py` | /exchange-rates | TCMB döviz kuru |
| `warehouses.py` | /warehouses | Depo CRUD |
| `purchase_receipts.py` | /purchase-receipts | Mal kabul (MAK/MIA) |
| `purchase_orders.py` | /purchase-orders | Satınalma siparişi (SAS) |
| `purchase_requisitions.py` | /purchase-requisitions | Satınalma talebi (SAT) |
| `procurement_workspace.py` | /procurement | Satınalma özet / ihtiyaç planlaması |
| `sales_settings.py` | /sales/settings | İrsaliye/paket ayarları |
| `sales_hub_kpi.py` | /sales | Satış hub KPI |
| `sales_orders.py` | /sales/orders | Satış siparişi/teklif |
| `sales_reports.py` | /sales/reports | Satış belge akış raporu |
| `sales_deliveries.py` | /sales/deliveries | Satış teslimatı/irsaliye |
| `sales_invoices.py` | /sales/invoices | Satış faturası (standart/serbest/iade) |
| `accounting_setup.py` | /accounting | Şube, kasa, banka hesabı tanımları |
| `gl_accounts.py` | /gl-accounts | Hesap planı |
| `fi_documents.py` | /fi-documents | Muhasebe belgeleri (BKPF benzeri) |
| `voucher_entries.py` | /voucher-entries | KOBİ fiş girişi |
| `accounting_postings.py` | /accounting/postings | Kasa/banka/cari alt defter fişleri |
| `vat_rates.py` | /vat-rates | KDV oranları |
| `withholding_codes.py` | /withholding-codes | Tevkifat kodları |

### 2.2 Servis Katmanı (`app/services/`) — Domain Bazlı

**Satınalma:** `purchase_requisition_service` (SAT, `SAT-YYYY-NNNNNN`),
`purchase_order_service` (SAS, `SAS-YYYY-NNNNNN`), `purchase_receipt_service`
(MAK/MIA, 101/122 hareketleri), `procurement_workspace_service`,
`requirements_planning_service` (MRP-lite).

**Satış:** `sales_order_service`, `sales_delivery_service` (601 çıkış),
`sales_invoice_service`, `sales_return_order_service`, `sales_return_invoice_service`,
`sales_order_flow_status`, `sales_order_money`, `sales_hub_kpi_service`,
`sales_document_flow_report_service`, `sales_settings_service`.

**Finans/Muhasebe:** `fi_document_service` (BKPF), `fi_posting_service` (post kuralları,
denge kontrolü, `FI-YYYY-XXXXXXXXXX`), `voucher_entry_service` (KOBİ fiş),
`subledger_posting_service` (kasa/banka/cari alt defter), `accounting_setup_service`,
`gl_account_service`, `check_service`.

**Stok/Malzeme:** `stock_service` (SAP MM uyumlu hareket türleri), `warehouse_service`,
`material_service`, `material_image_service`, `material_import_job_service` (ARQ),
`material_price_history_writer`, `material_relation_service`, `material_group_service`,
`material_supplier_service`, `unit_of_measure_service`,
`unit_of_measure_conversion_service`, `tenant_stock_settings_service`.

**Üretim:** `bom_service` (BOM CRUD, revizyon logu), `production_service`
(üretim emri, 131/261 hareketleri).

**Cari:** `partner_service`, `partner_address_service`, `partner_code_setting_service`.

**Tenant/Kullanıcı:** `tenant_service` (şema yaratma), `tenant_schema_sync_service`
(başlangıçta şema senkronizasyonu), `user_service`, `auth_service`, `registration_service`,
`security_service`, `email_service`, `login_tenant_resolution_service`.

**Diğer:** `tcmb_exchange_rate_service` (TCMB XML API), `general_bank_code_service`,
`user_bank_code_service`, `tcmb_bank_branch_service`, `withholding_code_service`.

---

## 3. Önemli İş Akışları

### 3.1 Satınalma: Talep → Sipariş → Mal Kabul → Fatura

1. **SAT Taslak** → şube/personel doğrulama, `SAT-YYYY-NNNNNN` numara, satırlar.
2. **SAT Onay**: `draft` → `submitted` → `approved`.
3. **SAS Oluşturma**: tedarikçi + şube + para birimi, opsiyonel SAT bağlantısı (`SAS-YYYY-NNNNNN`).
4. **Mal Kabul (post)**: her satır için `StockService.post_movement(101, ...)` →
   `stock_balances` güncelleme, malzeme son/ortalama alış fiyatı güncelleme,
   `material_price_history` kaydı. İade için 122.
5. **Tedarikçi Fatura Kaydı**: MAK üzerinden `VoucherEntryService` ile
   `SUPPLIER_PURCHASE_INVOICE` fişi → cari borç.

### 3.2 Satış: Teklif → Sipariş → Teslimat → Fatura

1. **Teklif** (`order_kind=QUOTE`): paket malzeme snapshot.
2. **Sipariş** (`order_kind=NORMAL`): `CONFIRMED` statüsünde stok rezervasyonu.
3. **İrsaliye**: `post_movement(601)` çıkış, rezervasyon tüketimi.
4. **Fatura**: irsaliyeli (fatura–irsaliye bağlantısı) veya irsaliyesiz/serbest
   (önce 601, sonra fatura) → `VoucherEntryService` ile cari alacak. E-fatura alanları mevcut.
5. **İade**: iade siparişi → iade irsaliyesi (603 giriş) → kredi notu (`CREDIT_NOTE`).

### 3.3 Finans — İki Muhasebe Katmanı

- **FI Documents** (`fi_documents` + `fi_universal_journal_lines`): SAP BKPF/BSEG benzeri
  tam GL. `FiPostingService` dönem hesaplama, denge ve hesap postlanabilirlik kontrolü.
- **Voucher Entries** (`voucher_entry_headers/lines`): KOBİ düzeyinde basit fiş girişi,
  `fi_documents`'tan bağımsız. Türler: PARTNER_DEBIT/CREDIT/VIRMAN,
  SUPPLIER_PURCHASE_INVOICE, CASH_*, BANK_*.
- **GL Hesap Eşleme** (`gl_account_mapping`): modül bazlı otomatik hesap eşleme.

---

## 4. Multi-Tenancy (Schema-per-Tenant)

PostgreSQL şema bazlı izolasyon:

- **Şema yaratma** (`tenant_service.py`): `t_{uuid12hex}` formatında şema,
  `TenantBase.metadata.create_all()`, sistem seed (UoM, varsayılan şube/depo).
- **Request izolasyonu**: `TenantMiddleware` → `X-Tenant-ID` header kontrolü;
  `get_tenant_session()` → `SET search_path TO "{schema}", public`;
  `_reset_search_path()` (checkin event) → havuza dönen bağlantıda `search_path` sıfırlama.
- **JWT**: `payload["tenant_id"]` ile `X-Tenant-ID` header eşleşmesi zorunlu.
- **İzin seviyeleri**: `verify_system_api_key`, `require_superuser`,
  `require_tenant_user_manager`.
- **Şema senkronizasyonu** (`tenant_schema_sync_service.py`): uygulama başlangıcında
  tüm tenant şemalarında `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` ile migration benzeri
  güncelleme + seed.

---

## 5. Frontend Yapısı

### 5.1 Feature Domainleri (`src/features/`)

`auth`, `admin`, `authorization`, `bom`, `cek`, `dashboard`, `finance`, `materials`,
`partners`, `procurement` (30+ bileşen), `production`, `sales`, `security`, `settings`,
`stock`, `tenant`, `ui-layout`.

### 5.2 API Client (`src/services/api.ts`)

Tek Axios instance: request interceptor `Bearer token` + `X-Tenant-ID` ekler;
response interceptor 401'de sessiz `refresh_token` yenileme yapar, başarısızsa logout.
Tarayıcıda boş baseURL (Next.js rewrites), SSR'da `API_SERVER_INTERNAL_URL`.
İstemci durumu: Zustand `useAuthStore`. Sunucu durumu: `@tanstack/react-query`.

### 5.3 App Router (`src/app/`)

Route grupları: `(auth)`, `(dashboard)/dashboard/`, `admin/`, `login/`. ~95 sayfa.
Ana dashboard bölümleri: `cari`, `materials`, `bom`, `stock`, `procurement`,
`production`, `sales`, `finance-management`, `accounting`, `cek`, `settings`, `security`.

---

## 6. Veritabanı

- **`public` şeması**: `tenants`, `registration_requests`.
- **Her tenant şeması** (`t_XXXX`): users, branches, warehouses, partners, material_master
  (+ gruplar/tedarikçi/alternatif/müşteri/fiyat geçmişi), units_of_measure, stock_balances
  (material+warehouse UNIQUE), stock_movements, bom_*, purchase_*, sales_*, production_*,
  gl_accounts, fi_documents, voucher_entry_*, cash_journals, bank_accounts, checks,
  exchange_rates, document_number_sequences.
- **Alembic**: `alembic/versions/` altında 43 migration (`YYYYMMDD_NN_*.py` formatı).
- **Manuel SQL**: `backend/migrations/` altında 7 ham SQL dosyası (Alembic dışı).

---

## 7. Testler (`backend/tests/` — 24 dosya)

- **Integration (3):** `test_db_smoke`, `test_http_api_skeleton`, `test_tenant_schema_smoke`.
- **Unit (21):** FI posting, BOM şema, satınalma iade/silme güvenceleri, satış akışları
  (kredi notu, irsaliye, iade limitleri, e-fatura, akış durumu, para hesaplama),
  stok hareket/iptal, fiş giriş validasyonu, üretim planlama.
- Çalıştırma: `cd ERP-Backend/backend && python -m pytest tests -q`.

---

## 8. Teknoloji Yığını

**Backend:** FastAPI ≥0.115, Uvicorn, SQLAlchemy 2.0 async, asyncpg, Alembic ≥1.14,
Pydantic ≥2.10, PyJWT, bcrypt, redis, arq (async job queue), httpx, Pillow.

**Frontend:** Next.js 16.2.1, React 19.2.4, @tanstack/react-query 5, axios, zustand 5,
tailwindcss 4, lucide-react, exceljs, vitest, TypeScript 5.

**Config (`app/core/config.py`):** JWT HS256 (access 120dk, refresh 7gün), upload `/var/app/uploads`
max 5MB, CORS localhost:3000/5173, rate limit 60 istek/dk, opsiyonel SMTP, `SYSTEM_API_KEY`.

---

## 9. Dikkat Edilecek Noktalar / Açık Konular

1. **Çift migrasyon katmanı:** Alembic (43 migration) + `TenantSchemaSyncService`
   (başlangıçta `ALTER TABLE IF NOT EXISTS`). Hangisinin asıl mekanizma olduğu net değil.
2. **İki muhasebe katmanı:** `fi_documents` ve `voucher_entries` bağımsız çalışıyor;
   hangi akışın hangisine yazdığı belgelenmemiş.
3. **E-fatura:** `sales_invoice_headers`'da alanlar (`e_invoice_uuid` vb.) var ama
   gönderim/alım servis implementasyonu yok.
4. Kod tabanında `TODO`/`FIXME`/`HACK` yorumu yok.
5. **Navigation catalog:** ekran tabanlı yetki tanımlı ama `required=()` boş; yetki
   `screen_override_route_ids` (tenant bazlı kısıtlama) ile yapılıyor.
6. Temizlik adayları: `materials/liste-yedek/page.tsx`, `features/materials/other_fragment.txt`.
7. **ARQ worker** yalnızca toplu malzeme aktarımı için kullanılıyor.
8. **Stok hareket türleri** SAP MM numaralandırması (101/102/122/131/261/601/603...).
9. `procurement_workspace` vs `procurement_creator_display` arasındaki sorumluluk ayrımı
   belgelenmemiş.
10. `Tenant.stock_multi_warehouse_enabled` bayrağı çoklu depo mantığını koşullu açıyor
    (varsayılan `false`).
