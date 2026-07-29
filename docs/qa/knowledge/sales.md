# QA Bilgi Tabanı — Satış (Sales)

> Kaynak: kod okuması (FastAPI backend + Next.js frontend) + `docs/qa/` satış/entegrasyon raporları.
> Çok kiracılı (multi-tenant): tüm satış tabloları `TenantBase`'ten türer; sorgular her zaman aktif kiracı oturumu (`get_tenant_session` / `get_tenant_uuid`) üzerinden çalışır. Belge no üreticileri, kredi/iade tavanları, KPI'lar **kiracı bazında** izoledir.
> Tarih: 2026-06-29. Emin olunamayan noktalar **DOĞRULANMALI** olarak işaretlendi.

---

## 1. Genel Bakış

Satış modülü, klasik **Teklif → Sipariş → Teslimat (İrsaliye) → Fatura** zincirini ve yanında **rezervasyon**, **ihtiyaç planı (SAT/üretim tetikleme)** ile **iade (return order + credit note)** akışlarını yönetir.

Ana akış (NORMAL sipariş):
1. **Teklif (Quote):** Yalnız ön yüzde tutulan referans/taslak kavramı; backend siparişte `quote_reference`/`quote_date` snapshot'ı olarak görünür (`POST /sales/orders/from-quote`). Ayrı bir teklif tablosu yoktur.
2. **Sipariş (Order):** `DRAFT` oluşturulur. Satır girişinde rezervasyon **giriş anında** yazılır (`enforce_available=False` — talep rezervasyonu, eldekini aşabilir). Onayda (`confirm`) kredi limiti kontrol edilir, durum `CONFIRMED` olur ve **ihtiyaç planı otomatik onaylanır** (SAT + planlı üretim emirleri).
3. **Teslimat (Delivery):** Yalnız `delivery_note_policy == REQUIRED` siparişlerde kullanılır. POST anında **601 stok çıkışı** basar, rezervi tüketir, sipariş satırının `delivered_quantity`'sini artırır.
4. **Fatura (Invoice):** İki tür stok davranışı:
   - **REQUIRED** sipariş → fatura **stok hareketi basmaz** (601'i teslimat bastı); yalnız `invoiced_quantity` ve cari fiş.
   - **NOT_USED** sipariş → fatura **601'i kendisi basar** (irsaliyesiz satış).
   - Ayrıca **serbest fatura (standalone)**: siparişsiz/irsaliyesiz, kendi 601'ini basar.
5. **İade:** İki yol — (a) kayıtlı faturadan **iade siparişi (RETURN order)** açılır → iade irsaliyesi (603 stok girişi) → **iade faturası (CREDIT_NOTE)**; (b) faturadan **doğrudan iade faturası**.

Her faturanın onayı (POSTED) bir **cari (voucher) fişi** oluşturur (alacak/borç). Kasa tahsilatı satış modülünde DEĞİL, finans/kasa modülündedir (bkz. §5).

---

## 2. Veri Modeli

Tüm tablolar `app/models/sales/` altında, hepsi `TenantBase`. Para alanları `Numeric(18,4)`, oranlar `Numeric(5,2)`.

### Sipariş
- **`sales_order_headers`** (`SalesOrderHeader`): `partner_id` (RESTRICT), `order_date`, `due_date`, `document_no`, `status` (DRAFT→…), `currency_code`/`exchange_rate`/`exchange_rate_date`, `delivery_note_policy` (REQUIRED|NOT_USED), `order_kind` (NORMAL|RETURN), `source_invoice_id` (iade siparişinin kaynak faturası), `warehouse_id`, `header_discount_type` (none|percent|amount) + `header_discount_value`, paket görünüm bayrakları (5 adet, ayardan kopyalanır), `quote_reference`/`quote_date`, `ship_to_address_snapshot`, `order_title`, `special_case_code/note`. İlişkiler: `lines`, `reservations`, `deliveries`, `invoices` (hepsi cascade delete-orphan).
- **`sales_order_lines`** (`SalesOrderLine`): `header_id` (CASCADE), `line_no` (header+line_no UNIQUE), `parent_line_id` (paket kök/bileşen ağacı), `line_kind` (**NORMAL | PACKAGE_ROOT | PACKAGE_COMPONENT**), `material_id` (RESTRICT) + snapshot alanları, `unit_of_measure_id`, `quantity`, `unit_price`, `line_discount_percent/amount`, `vat_rate`, `otv_rate`, `bom_header_id_snapshot` (dinamik paket BOM dondurma), **`delivered_quantity`**, **`invoiced_quantity`**, `source_invoice_line_id` (iade satırı kaynağı).

### Teslimat
- **`sales_delivery_headers`** (`SalesDeliveryHeader`): `sales_order_id` (CASCADE), `delivery_date`, `document_no`, `status` (DRAFT|POSTING|POSTED), taşıma alanları (`transport_method` ∈ OWN_VEHICLE/CARGO_COMPANY/CUSTOMER_PICKUP, sürücü/araç), `package_count`/`gross_weight_kg`/`volume_m3`, `estimated_arrival_at` (timestamptz), `warehouse_id`.
- **`sales_delivery_lines`** (`SalesDeliveryLine`): `header_id` (CASCADE), `sales_order_line_id` (RESTRICT), `quantity`. (Fiyat/birim taşımaz — siparişten türetilir.)

### Fatura
- **`sales_invoice_headers`** (`SalesInvoiceHeader`): `sales_order_id` (CASCADE, **nullable** — serbest fatura), `partner_id` (RESTRICT), para/kur, `due_date`, `sales_delivery_id` (legacy tek teslimat, SET NULL), `invoice_date`, `document_no`, `status` (DRAFT|POSTING|POSTED), **`invoice_kind`** (STANDARD|CREDIT_NOTE), `source_invoice_id` (iade faturası kaynağı, RESTRICT), `return_reason`, e-Fatura alanları (`e_invoice_uuid/status/sent_at/response_*/type`), `warehouse_id`, `billing_address_snapshot`. İlişkiler: `lines`, `invoice_delivery_links`, `invoice_order_links`, `source_invoice`/`credit_children` (öz-referans).
- **`sales_invoice_lines`** (`SalesInvoiceLine`): `header_id`, `line_no`, `sales_order_line_id` (nullable, RESTRICT), `source_invoice_line_id` (iade için), `material_id` (nullable — serbest faturada serbest satır olabilir), birim/miktar/fiyat/iskonto/`vat_rate`/`otv_rate`.

### Link tabloları (çoklu bağlantı)
- **`sales_invoice_order_links`**: (invoice, order) — UNIQUE; **çoklu sipariş tek fatura**.
- **`sales_invoice_delivery_links`**: (invoice, delivery) — UNIQUE; **çoklu irsaliye tek fatura**. (Legacy `sales_invoice_headers.sales_delivery_id` ile birlikte kullanılır.)

### Rezervasyon / İhtiyaç planı / Paket / Ayarlar
- **`sales_stock_reservations`** (`SalesStockReservation`): `sales_order_id`/`sales_order_line_id` (CASCADE), `material_id`, `warehouse_id`, `unit_of_measure_id`, **`quantity_open`**, `status` (open|closed). Stok hareketi **oluşturmaz** — yalnız `stock_balance.reserved_quantity`'yi `apply_reservation_delta` ile günceller.
- **`sales_requirement_plan_headers`** (`SalesRequirementPlanHeader`): `sales_order_id` (UNIQUE — sipariş başına tek plan), `status` (DRAFT|APPROVED), `warehouse_id`, `procurement_requisition_ids` (JSONB — oluşan SAT id listesi), `approved_at/by`.
- **`sales_requirement_plan_lines`**: `bucket` (**PURCHASE | PRODUCTION**), `sales_order_line_id`, `material_id`, `order_qty_snapshot`, `on_hand_qty`, `requirement_qty`, `min_order_qty`, `suggested_qty`, `purchase_qty` (kullanıcı düzenlenebilir), `supplier_partner_id`. UNIQUE(header, so_line, bucket, material).
- **`sales_packages`** / **`sales_package_lines`** (`SalesPackage`): satış paketi (set/kit) **tanımı** — `package_no` (PKG-YYYY-N), `status` (draft|active|passive), `base_price`, geçerlilik tarihleri, satırlar (`material_id`, `quantity`, `uom_id`, `unit_price`, `discount_percent`, `is_mandatory`). **Önemli:** Bu tablo malzeme bundle'ı (DYNAMIC/STATIC) ve onun mal hareketinden **bağımsızdır**; yalnız satış paketi katalog tanımıdır.
- **`sales_settings`** (`SalesSettings`): kiracı başına tek satır — 5 paket görünüm/fiyat bayrağı. Yeni sipariş başlığına kopyalanır.

### Belge no şemaları (kiracı bazlı, seri ayrımı)
- Sipariş/Teklif: UI serisi (DOĞRULANMALI — backend `document_no` opsiyonel, max_len 64).
- **Teslimat (irsaliye): `3` ile başlar, 10 hane** (`_next_auto_document_no`, 3_000_000_000+).
- **Fatura: `4` ile başlar** (`_next_auto_document_no`, 4_000_000_000+).
- **Paket: `PKG-YYYY-N`**.

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Sipariş durum makinesi

`sales_order_flow_status.order_status_from_stock_managed_lines` — **stok yönetilen** NORMAL/PACKAGE_COMPONENT satırlardan hesaplar; öncelik **fatura > teslimat > onay**:

| Koşul (stok satırları üzerinden) | Durum |
|---|---|
| Satır yok | `CONFIRMED` |
| Herhangi `invoiced_qty > 0` ve **hepsi** `invoiced ≥ quantity` | `INVOICED` |
| Herhangi `invoiced_qty > 0` (kısmi) | `PARTIALLY_INVOICED` |
| Herhangi `delivered_qty > 0` ve **hepsi** `delivered ≥ quantity` | `DELIVERED` |
| Herhangi `delivered_qty > 0` (kısmi) | `PARTIALLY_DELIVERED` |
| Aksi | `CONFIRMED` |

Manuel durum geçişleri (servis):

| Geçiş | Önkoşul / Etki | Kaynak |
|---|---|---|
| (yok) → `DRAFT` | `create` / `create_from_quote` / iade taslağı; rezervasyon giriş anında yazılır | `sales_order_service.create` |
| `DRAFT` → `CONFIRMED` | `confirm`: kredi limiti OK; eksik rezerv tamamlanır; **ihtiyaç planı `approve`** (NORMAL'de) | `confirm` (:1128) |
| `CONFIRMED` → `DRAFT` | `revoke_confirmation`/cancel: hiçbir satırda delivered/invoiced > 0 olmamalı; SAT'lar SAS'a bağlı değilse silinir, PLANNED üretim iptal, rezerv serbest | `revoke_confirmation` (:1237) |
| `CONFIRMED`/kısmi → güncelleme | `update`: yalnız DRAFT veya **faturasız & teslimatsız** CONFIRMED; eski rezervler iade edilir, satırlar yeniden yazılır | `update` (:744) |
| → silme | `delete_uninvoiced`: fatura YOK, delivered/invoiced=0, POSTED irsaliye YOK; taslak irsaliyeler + SAT'lar + rezervler temizlenir | `delete_uninvoiced` (:1267) |
| `CONFIRMED`/teslim/fatura sonrası | durum otomatik `order_status_from_stock_managed_lines` ile yeniden hesaplanır | teslimat/fatura servisleri |

> "Flow status" (liste ekranı akış rozetleri) ayrıca `_order_to_flow_summary` ile hesaplanır: `teklif/siparis/teslimat/fatura/efatura/production` adımlarının her biri `pending|partial|done|not_applicable|cancelled|draft|active`. Paket kökleri bileşenlere "min oran" ile çevrilir (`_flow_package_equivalent_sum`). NOT_USED siparişlerde teslimat adımı `not_applicable`.

### 3.2 Para/tutar hesabı (`sales_order_money.header_grand_total_inc_vat`)

Yalnız `NORMAL` ve `PACKAGE_ROOT` satırlar (bileşenler kök fiyatına yansıdığı için **çift sayım önlenir**):

```
satır_brüt        = quantity * unit_price
satır_net_ex      = satır_brüt − (net*pct/100) − amount         # ≥ 0 (clamp)
toplam_net_ex     = Σ satır_net_ex
# Başlık iskontosu:
#   percent: her satır net'i (1 − p/100) ile çarpılır
#   amount : min(amt, toplam_net_ex) tutarı net'e orantılı dağıtılır
otv_satır         = net_after_header * (otv_rate/100)
vat_satır         = (net_after_header + otv_satır) * (vat_rate/100)   # KDV, ÖTV dahil matrah üzerinden
genel_toplam      = Σ(net_after_header) + Σ otv + Σ vat
```

> **Tevkifat (withholding) — GÜNCELLENDİ 2026-07-25 (2. tur ile önyüz eklendi):**
> - **Önyüz satış tutarı (`salesTotals.ts`):** `computeOrderMoneyTotals` artık `withheldTotal` + `payable` döndürür; `LineMoneyInput.withholdingRatio` satırın **malzemesindeki** `withholding_tax_code`'tan (`useWithholdingRatioMap` → `rate_numerator/10`) çözülür. 4 workspace (Standalone/Invoice/Order/Quote) dip toplam + footer'da **"Tevkifat"** ve **"Ödenecek Tutar"** gösterir. İade faturasında tevkifat uygulanmaz (backend IADE ile tutarlı). *Not: satır-bazlı kuruş yuvarlama paritesi (M1) hâlâ ayrı iş.*
> - **e-Fatura UBL zinciri (`ebelge_sales_service.sales_to_ubl` + `ebelge_ubl.build_invoice_ubl`):** Fatura satırındaki `withholding_tax_code` (malzemeden snapshot) katalogdan (`app.core.withholding_codes`) oranı çözer; herhangi bir satırda tevkifat varsa **belge tipi `TEVKIFAT`**, `WithholdingTaxTotal` bloğu üretilir ve `PayableAmount = TaxInclusive − Σ(tevkif edilen KDV)`. İadede belge tipi `IADE` kalır (tevkifata dönmez).
> Fatura cari fişi tutarı aynı KDV/ÖTV kırılımını `_line_amount_breakdown_for_voucher` ile satır satır hesaplar (tevkifat finans fişini etkilemez; yalnız e-Fatura ödenecek tutarını).

### 3.3 Kısmi teslimat / kısmi fatura ve miktar denetimi

- **Teslimat cap'i** (`_apply_delivery_line_inputs`, `_validate_new_delivery_totals_against_order`): `li.quantity ≤ (sipariş.quantity − delivered_quantity)`. İade siparişinde ek olarak `≤ (quantity − invoiced_quantity)`. Aşımda **400** "Teslim miktarı kalan sipariş miktarını aşamaz." Paket kökünde oran ile bileşenlere yayılır (`component_qty_for_package_delivery`).
- **Fatura cap'i**: REQUIRED → `≤ (delivered_quantity − invoiced_quantity)` (ayrıca seçilen irsaliyelerin satır miktarlarına göre ikinci tavan); NOT_USED → `≤ (quantity − invoiced_quantity)`. Aşımda 400.
- **Çoklu sipariş tek fatura** (lockstep, backend): tüm siparişlerde **partner_id, currency, exchange_rate, warehouse_id aynı** olmalı; REQUIRED politikalı sipariş bu yola **karışamaz** (irsaliyeli faturada farklı yol); aksi halde 400. `invoice_order_links` ile bağlanır.
- **Çoklu irsaliye tek fatura**: tüm irsaliyeler **aynı siparişten** ve **POSTED** olmalı; `invoice_delivery_links` ile bağlanır; tavanlar irsaliye satır miktarlarına orantılı dağıtılır.

### 3.4 Rezervasyon mantığı

- **Ne zaman oluşur:** Sipariş **create/update anında** (`_ensure_order_reservations`, `enforce_available=False` → **talep rezervasyonu**, eldekini aşabilir). `confirm`'de eksik rezerv tamamlanır. RETURN siparişlerde rezerv **yapılmaz**.
- **Hangi satırlar:** `NORMAL` ve `PACKAGE_COMPONENT`, yalnız `stock_management_enabled` malzemeler. `PACKAGE_ROOT` rezerve edilmez (bileşenleri edilir).
- **Stok bakiyesiyle ilişki:** Rezerv stok **hareketi** üretmez; yalnız `stock_balances.reserved_quantity` artar/azalır (`apply_reservation_delta`). `available = on_hand − reserved`.
- **Teslimatta düşülür mü:** Evet. 601 basıldıktan sonra `_consume_reservation_for_line` o satırın açık rezervlerini (FIFO, created_at) tüketir; rezerv kalanı 0'a inince `closed`. Teslimat iptalinde rezerv **geri açılır** (`_restore_reservation_for_order_line`).
- **X-4 koruması (kullanılabilir stok kapısı):** Negatif-stok kapalı malzemede teslimat, **eldeki − (diğer siparişlerin rezervi)** yetersizse **409** ile reddedilir ("başka siparişler için rezerve edilmiş stoğu aşıyor"). Bu, "rezerve stok korunmuyor" (X-4) bulgusunun düzeltmesidir.

### 3.5 İade kuralları

- **İade siparişi** (`order_kind=RETURN`, `source_invoice_id` zorunlu): yalnız **POSTED, STANDARD** faturadan; **siparişe bağlı** fatura gerekir (serbest faturada iade siparişi açılmaz → iade faturası ekranı). Her satırda `source_invoice_line_id` zorunlu; miktar **kalan iade tavanını** (`fatura_miktarı − (direkt credit note + aktif iade siparişleri)`) aşamaz (400). Aynı kaynak faturadan açık DRAFT iade siparişi varsa o döndürülür (idempotent).
- **İade faturası (CREDIT_NOTE):** İki yol — **REQUIRED yol** (iade siparişine bağlı; tavan = iade siparişi teslimat açığı `delivered − invoiced`) ve **doğrudan yol** (kaynak faturadan; tavan = kaynak satır kalanı). Onayda **603 stok girişi** (REQUIRED'da irsaliye bastıysa fatura basmaz) + **cari alacak fişi** (`CUSTOMER_SALES_RETURN_INVOICE`). `return_reason` başlıkta saklanır.
- İptal/silme: POSTED iade/standart fatura silinince 602/604 ters hareketler + cari fiş geri alınır; e-Fatura gönderilmiş (`SENT`/`ACCEPTED`) faturada kilitlenir.

### 3.6 Guard'lar (satır-kabul katmanı — ön yüz atlansa bile tutar)

- `assert_partner_usable(partner, "sales")`: cari **ACTIVE** + **is_customer** + **sales_blocked değil** olmalı. (X-1, X-2 düzeltmesi.)
- `assert_material_usable(mat, "sales")`: malzeme aktif + kullanımdan kaldırılmamış + `sales_blocked` değil.
- `assert_uom_for_material(mat, uom_id)`: satır birimi malzemenin tanımlı birimlerinden (base/sales/purchase/stock) biri olmalı (X-5 düzeltmesi).

---

## 4. API Yüzeyi

Tüm uçlar `get_current_user` + tenant oturumu ile korunur. Prefix'ler `router.py`'den.

### `/api/v1/sales/orders` (sales_orders.py)
| Method Path | Amaç |
|---|---|
| GET `` | Sipariş listesi (filtre: status, partner, tarih, document_no, currency) |
| GET `/flow-summary` | Liste + teslimat/fatura/e-fatura/üretim akış özeti (NORMAL+RETURN) |
| GET `/{id}` | Sipariş detay |
| GET `/{id}/return-credit-context` | İade siparişi → kaynak fatura(lar) + satır başına açık iade miktarı |
| GET `/{id}/requirement-plan` | İhtiyaç planı detay (`refresh` ile yeniden hesap) |
| PUT `/{id}/requirement-plan/lines` | Plan satın alma miktarını düzenle (yalnız DRAFT plan) |
| POST `/{id}/requirement-plan/approve` | Planı onayla → SAT + planlı üretim |
| POST `` | Sipariş oluştur (DRAFT) |
| PUT `/{id}` | Sipariş güncelle |
| POST `/from-quote` | Tekliften sipariş |
| POST `/return-draft` | Faturadan iade siparişi taslağı |
| POST `/{id}/confirm` | Onayla (rezerv + SAT + üretim) |
| POST `/{id}/cancel` | Onay iptali (DRAFT'a dön) |
| DELETE `/{id}` | Faturasız siparişi sil |

### `/api/v1/sales/deliveries` (sales_deliveries.py)
| Method Path | Amaç |
|---|---|
| GET `` | İrsaliye listesi (faturalanmamış açık miktar ipucu dahil) |
| GET `/{id}` | İrsaliye detay |
| POST `` | İrsaliye oluştur + **601 stok çıkışı** (POSTED) |
| PATCH `/{id}` | İrsaliye güncelle (yalnız POSTED + faturasız; satır değişince rollback+yeniden post) |
| DELETE `/{id}` | İrsaliyeyi sil (602 ters + miktar/rezerv geri al; faturasız olmalı) |

### `/api/v1/sales/invoices` (sales_invoices.py)
| Method Path | Amaç |
|---|---|
| GET `` | Fatura listesi (kapsamlı filtre + iade kapsam rozeti) |
| GET `/{id}` | Fatura detay |
| POST `` | Sipariş bazlı fatura oluştur+onayla (REQUIRED: irsaliyeden; NOT_USED: 601 burada) |
| POST `/standalone` | Serbest fatura **taslağı** |
| PUT `/{id}/standalone` | Serbest fatura taslağını güncelle |
| POST `/{id}/post` | Serbest faturayı onayla (601 + cari fiş) |
| PUT `/{id}/replace`, `/standalone/replace`, `/credit-note/replace` | Kayıtlı faturayı yerinde değiştir (rollback + aynı no ile yeniden) |
| GET `/{id}/returnable-lines` | İade edilebilir satırlar |
| POST `/credit-notes/draft` | İade faturası taslağı |
| PUT `/{id}/credit-note/draft` | İade taslağı güncelle |
| POST `/{id}/credit-note/post` | İade faturasını onayla (603 + iade cari fişi) |
| POST `/{id}/e-invoice/send` | e-Fatura gönderim kaydı (yalnız POSTED) |
| DELETE `/{id}` | Taslak sil **veya** POSTED faturayı geri al (stok + cari fiş) |

### Diğer
| Method Path | Amaç |
|---|---|
| `/api/v1/sales/packages` GET/POST/PUT/DELETE, `/{id}/activate`, `/{id}/clone`, `/preview-auto-name` | Satış paketi CRUD |
| `/api/v1/sales/reports/document-flow` GET | Belge akış raporu (sipariş↔teslimat↔fatura↔iade dökümü) |
| `/api/v1/sales/settings` GET/PATCH | Paket görünüm ayarları |
| `/api/v1/sales/hub/kpi-summary` GET | Dönem bazlı KPI kartları (TRY) |

---

## 5. Modüller-Arası Kontratlar (EN ÖNEMLİ)

### GİDEN

**Teslimat → STOK (601/603 çıkış/giriş)** — `SalesDeliveryService._apply_delivery_line_inputs`
- NORMAL teslimat: `stock.post_sales_delivery_601(reference_type="SALES_DELIVERY")` → her stok yönetilen satır/bileşen için 601 çıkış. İptal: 602 (`SALES_DELIVERY_CANCEL`).
- İade teslimatı (RETURN sipariş): `stock.post_return_delivery_603` → 603 giriş. İptal: 604.
- 601 sonrası rezerv tüketimi `_consume_reservation_for_line` ile (FIFO). 601'in kendi `reservation_release_qty=0`; rezerv ayrı düşülür.

**Fatura → STOK (601)** — yalnız **NOT_USED** sipariş veya **serbest fatura**'da. `reference_type="SALES_INVOICE"`. REQUIRED'da fatura stok basmaz (teslimat bastı). İptal: 602 (`SALES_INVOICE_CANCEL`).

**Fatura → FİNANS / cari (voucher)** — `SalesInvoiceService._auto_post_partner_debit_voucher` / `_auto_post_partner_credit_voucher`
- Standart fatura onayı → `VoucherEntryService.create_posted` ile **`CUSTOMER_SALES_INVOICE`** (seri `SF`), tutar = satır net+vergi toplamı (yerel para). Idempotent: `bank_counterparty_label` içinde `AUTO_SALES_INVOICE:{invoice_id}` marker'ı.
- İade faturası onayı → **`CUSTOMER_SALES_RETURN_INVOICE`** (seri `SI`), marker `AUTO_SALES_CREDIT_NOTE:{id}`.
- Varsayılan şube yoksa 400. Geri uyumluluk: eski `PARTNER_DEBIT`/`PARTNER_CREDIT` türleri de marker eşleşmesinde sayılır.
- **Kasa tahsilat:** Satış faturası servisinde **kasa/tahsilat üretilmez** — fatura yalnız cari alacak (voucher) yazar. Kasa tahsilatı finans modülünde ayrıca yapılır (son commit `kasa tahsilat doğrulaması` finans tarafında). DOĞRULANMALI: tahsilat ile cari kapatma satış ekranlarından tetiklenmiyor.

**Rezervasyon → STOK** — `stock.apply_reservation_delta` yalnız `reserved_quantity`'yi değiştirir; hareket üretmez. Sipariş create/update/confirm'de artar, teslimatta düşer, iptal/onay-iptalinde geri açılır.

**Sipariş onayı → İHTİYAÇ PLANI → SATINALMA/ÜRETİM** — `SalesRequirementPlanService.approve`
- PURCHASE kovası → her malzeme için **SAT (PurchaseRequisition)** oluştur + `submit` (tek kullanıcıda doğrudan onaya geçebilir — bkz. G-3).
- PRODUCTION kovası → `ProductionService.plan_from_sales_order` + `ensure_orders_for_sales_requirement_production_lines` ile **PLANNED üretim emirleri**.
- Plan **tek seviye**: mamulü PURCHASE/PRODUCTION'a atar, bileşenlerine inmez (çok seviyeli MRP yok — ÜR-4 ertelendi).

### GELEN

- **Müşteri = partner (cari):** `assert_partner_usable(..., "sales")` ile **ACTIVE + is_customer + sales_blocked değil** zorlanıyor. (Eski "cari blok/rol satışta zorlanmıyor" X-1/X-2 bulgusu **DÜZELTİLDİ**; raporda "zorlanmıyor" deniyordu — güncel kodda zorlanıyor.) Kredi limiti + kredi bloğu `confirm`'de kontrol edilir (`_check_credit_limit`).
- **Malzeme aktif/blok:** `assert_material_usable(..., "sales")` create/update satır-kabulünde.
- **Stok bakiyesi:** Rezervasyon ve teslimat `StockService.fetch_balance_entity` / `apply_reservation_delta` üzerinden; negatif-stok kapısı `allow_negative_stock`'a bağlı.
- **Fiyat:** Satır fiyatı verilmezse `material.sales_price` snapshot'lanır; dinamik paket bileşeni `sales_price` ile fiyatlanır. KDV/ÖTV önce override, yoksa `material.sales_vat_rate`/`special_consumption_tax_rate`. Teslimatta `record_sales_order_line_price_event` ile fiyat geçmişi yazılır.
- **Birim:** `assert_uom_for_material` ile malzemenin tanımlı birimi olması zorlanıyor (X-5 düzeltmesi).
- **İhtiyaç planı → satınalma/üretim:** yukarıda (GİDEN).

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

### Süreç entegrasyonu (kaynak: `surec-entegrasyon-test-raporu.md` — **tümü DÜZELTİLDİ, 2026-06-27**)
- **X-1** `sales_blocked` müşteriye satış engellenmiyordu → `assert_partner_usable` ile düzeltildi.
- **X-2** Müşteri rolü olmayan cariye satış yapılabiliyordu → `is_customer` zorlandı.
- **X-4** Rezerve stok başka siparişin teslimatında korunmuyordu (çift tahsis) → teslimatta "kullanılabilir stok" kapısı (`_consume_reservation_for_line`, 409).
- **X-5** Malzemeye ait olmayan birimle satış → `assert_uom_for_material`.
- Doğru çalışan bağlar: kredi bloğu/limiti onayda (A2/A3), sipariş onayı rezerv yapıyor (C2), negatif-stok kapalıda fazla teslimat engelli (C1), sipariş satırından fazla teslimat engelli (C4), teslimatlı sipariş silinemiyor (G1), pasif malzemeyle sipariş engelli (G2), satış faturası cariye doğru yansıyor (I1).

### Ön yüz (kaynak: `satis-test-analiz-2026-06-22.md`)
Backend E2E 17/17 PASS — **sorunlar ağırlıkla ön yüzde**. Aşağıdakiler raporda **DÜZELTİLDİ** olarak işaretli (düzeltme günlüğü §5.1):
- **Sistemik #1 — Locale parse:** `1.500,00` → NaN/0 veya `1.500` → 1.5 sessiz veri kaybı. `parseSalesDecimal` (salesTotals.ts) ile sipariş (O-1 başlık iskontosu), teslimat (D-1 miktar/ağırlık/hacim), fatura (I-1), iade (R-1) düzeltildi. **Kalan:** O-2 pür-binlik belirsizliği (inherent), S-3 (gösterim/payload sapması).
- **Sistemik #2 — Enter ile istemsiz submit:** Enter → form gönderimi (teslimat 601, iade 603, credit note kesebilir). Enter-guard'ı teklif/sipariş/teslimat/fatura/iade formlarına eklendi (D-3, Q-1, I-8, R-5, O-8).
- **D-2** Teslimat miktar over-cap sessizce 6'ya clamp ediliyordu → görsel uyarı + submit engeli.
- **I-3** Çoklu sipariş faturada yalnız partner kilitliydi → currency/exchange_rate/warehouse'a genişletildi.
- **R-2** İade nedeni (`return_reason`) hiç gönderilmiyordu → input + payload eklendi.
- **D-8** Edit modunda depo PATCH desteklenmiyordu → select kilitlendi.
- **S-1/S-2/S-4** Serbest fatura: miktar yuvarlama satır düşmesi, kur auto-fill ezme, malzeme yeniden eşleşmede fiyat ezme → düzeltildi.

**Kalan/düşük (dokunulmadı):** O-6 (sipariş `confirm` onay diyaloğu yok — tek mis-click rezervasyon+SAT+üretim tetikler), D-4 (teslimat varış tarihi yıl/TZ gösterimi), D-10 (effect dep kırılganlığı, guard'lı), I-5/I-7 (return'e dönen fiyat sessiz yok sayma; e-Fatura popup kapanmıyor), R-3/R-4/R-6 (cap UX/prefill — yeni iade tam-iade ile ön-dolu, Enter ile tehlikeli kombinasyon), S-5/S-6, kur çağrısı 8× tekrarı (sipariş yükünde konsol gürültüsü), **login URL'ye kimlik sızıntısı** (native GET submit'e düşünce `?email=&password=`).

### 2026-06-29 QA turu (kaynak: `reports/satis-qa-2026-06-29.md`)
- **[YÜKSEK] Serbest fatura cari guard'ı EKSİKTİ — ÇÖZÜLDÜ (2026-06-29).** `sales_invoice_service.py`'de `assert_partner_usable` hiç çağrılmıyordu; serbest fatura (create/update/post standalone) yalnız malzemeyi doğruluyordu → bloklu/müşteri-olmayan cariye fatura + `CUSTOMER_SALES_INVOICE` fişi kesilebiliyordu (R-9/R-11; ön yüz filtresi yetmez). Düzeltme: `_assert_partner_usable_for_sales` eklendi ve üç giriş yoluna da bağlandı. *Kaynak: `sales_invoice_service.py` create_standalone_draft/update_standalone_draft/post_standalone_invoice.*
- **[YÜKSEK / KB-DRIFT] Sipariş guard'ları commit'li HEAD'de yoktu.** §3.6/§5'in "X-1/X-2/X-5 zorlanıyor" iddiası HEAD'de `sales_order_service.py` için geçerli değildi (yalnız kredi limiti vardı). Working-tree değişikliği `assert_partner_usable`/`assert_material_usable`/`assert_uom_for_material`'i şimdi ekliyor → **bu working-tree mutlaka deploy edilmeli**; aksi halde satış siparişinin ana yolu açık kalır.
- **[ORTA] `parseSalesDecimal` çok-gruplu binlik — ÇÖZÜLDÜ (2026-06-29).** `1.234.567` (virgülsüz çok nokta) son grubu ondalık sayıyordu (`→ 1234.567`); artık tüm noktalar binlik siliniyor (`→ 1234567`). Tek nokta hâlâ ondalık (`1500.00 → 1500`). O-2 belirsizliği bu yönüyle kapandı. *Kaynak: `salesTotals.ts:22-27`.*
- **[ORTA→DÜŞÜK / DOĞRULANDI, bug değil] X-4 kapısı `if rows:` + `allow_negative_stock`.** Rezervsiz stok-yönetimli satır aslında tüketim döngüsünde `remaining>0` → **409 ile bloklanır** (atlanmaz). Tek bypass `allow_negative_stock=True` malzemelerde X-4 çapraz-sipariş kapısının atlanması — bu **R-2'nin bilinçli ödünü** (negatif stoğa izin = aşırı çekime izin), bug değil. *Kaynak: `sales_delivery_service.py:89-103`.*

### Sistem geneli (kaynak: `sistem-zayif-yonler.md`)
- **G-3 (bilgi):** SAT `submit` doğrudan `approved` yapıyor (tek kullanıcıda ayrı onay görünmüyor).
- **ÜR-4 (ertelendi):** İhtiyaç planında **çok seviyeli MRP yok** — satış→satınalma planı yaprak bileşene inmiyor, üretim release'ine kadar gecikir.
- **Çoklu depo körlüğü / orphan:** Sipariş iptalinde yalnız PLANNED & teyitsiz üretim iptal; RELEASED emir/alt-emir/PR temizlenmeyebilir (DOĞRULANMALI — güncel kodda `_cancel_planned_production_for_sales_order` yalnız PLANNED).

---

## 7. Test Girdileri & Edge Case'ler

- **Locale:** Tutar/miktar alanlarına `1.500,00`, `1.250,5`, `0,0001` (sub-0.001 satır düşmesi), `2.500` (pür-binlik 2.5 mi 2500 mü?) gir; ekran toplamı ile **kaydedilen** değer birebir mi?
- **Enter:** Teslimat/iade/credit note formunda bir input'ta Enter → istemsiz POST/603/cari fiş oluşuyor mu?
- **Kısmi:** Sipariş 10 → 6 teslim → 4 teslim; her adımda durum `PARTIALLY_DELIVERED`→`DELIVERED`. Fatura 6+4. Teslim > açık veya fatura > teslim → 400 bekle.
- **Çoklu sipariş tek fatura:** Farklı currency/kur/depo/partner seç → 400 (alan bazlı neden). REQUIRED sipariş bu yola karışınca → 400.
- **Rezervasyon (X-4):** Stok 50; A siparişi 20 rezerve, B siparişi 40 teslim dene → **409** (kullanılabilir 30 < 40, negatif-stok kapalıysa).
- **İade tavanı:** Faturadan 10 iade siparişi + 10 daha → ikincisi tavan aşımı 400. İade faturası > iade siparişi teslimat açığı → 400.
- **Cari/rol:** sales_blocked müşteri, sadece-tedarikçi cari, pasif cari → satış create'te 400. Pasif/blok/discontinued malzeme → 400. KG malzemeyi LT ile → 400.
- **Kredi limiti:** Açık siparişler + yeni sipariş toplamı > limit (aynı para birimi) → confirm'de 400.
- **Paket (dinamik bundle):** Paket sipariş → bileşenler PACKAGE_COMPONENT olarak patlar; kök fiyatı bileşen toplamından türetilir; teslimat/fatura bileşene oranla yayılır; genel toplam kök üzerinden (çift sayım yok).
- **e-Fatura:** POSTED faturada `e-invoice/send` → `SENT`; tekrar gönderim engellenir; gönderilmiş faturada replace/delete kilitli.
- **Belge no:** İrsaliye 3..., fatura 4...; üst sınır (3_999_999_999) → 409.
- **Multi-tenant:** Bir kiracıda oluşan rezerv/SAT/voucher diğer kiracıya sızmamalı; belge no sayaçları ayrı.

---

## 8. Kaynak Dosyalar

**Modeller:** `ERP-Backend/backend/app/models/sales/` (sales_order_header/line, sales_delivery_header/line, sales_invoice_header/line, sales_invoice_order_link, sales_invoice_delivery_link, sales_stock_reservation, sales_requirement_plan_header/line, sales_package, sales_settings).

**Servisler:** `ERP-Backend/backend/app/services/`
- `sales_order_service.py` (create/update/confirm/revoke/delete, flow summary, iade tavanları)
- `sales_order_flow_status.py` (durum hesabı)
- `sales_order_money.py` (genel toplam KDV+ÖTV)
- `sales_delivery_service.py` (601/603, rezerv tüketimi, X-4 kapısı)
- `sales_invoice_service.py` (601, voucher, çoklu sipariş/irsaliye, credit note, e-Fatura)
- `sales_requirement_plan_service.py` (plan + SAT/üretim tetikleme)
- `sales_package_service.py`, `sales_settings_service.py`, `sales_hub_kpi_service.py`, `sales_document_flow_report_service.py`
- `sales_return_order_service.py` / `sales_return_invoice_service.py` (ince alt sınıflar)
- `partner_usage_guard.py`, `material_usage_guard.py` (paylaşılan kapılar)

**API:** `ERP-Backend/backend/app/api/v1/` (sales_orders, sales_deliveries, sales_invoices, sales_packages, sales_reports, sales_settings, sales_hub_kpi) + `router.py` (prefix'ler).

**Frontend:** `ERP-Frontend/src/features/sales/components/` (SalesOrderWorkspace, SalesDeliveryWorkspace, SalesInvoiceWorkspace, StandaloneSalesInvoiceWorkspace, SalesQuoteWorkspace, SalesInvoiceCreditDocumentPickerDialog, hub/* liste ekranları, packages/*) + `ERP-Frontend/src/app/(dashboard)/dashboard/sales/` (route sayfaları). Locale parser: `features/sales/.../salesTotals.ts` (`parseSalesDecimal`).

**QA raporları:** `docs/qa/satis-test-analiz-2026-06-22.md`, `docs/qa/satis-surec-test-senaryolari.md`, `docs/qa/surec-entegrasyon-test-raporu.md`, `docs/qa/sistem-zayif-yonler.md`, `docs/qa/ofu-tekstil-uctan-uca-analiz.md`. E2E: `docs/qa/scripts/sales_e2e_api.py`, `ofu_cross_process_tests.py`.
