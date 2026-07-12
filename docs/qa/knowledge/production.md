# QA Bilgi Tabanı — Üretim (Production)

> Kaynak: yalnızca koddan doğrulanmıştır (dosya:satır referanslı). Emin olunmayan noktalar **DOĞRULANMALI** ile işaretlidir.
> Tüm modeller `TenantBase`'ten türer → tüm tablolar **çok kiracılı (multi-tenant)**; tenant filtreleme oturum/sorgu katmanında otomatiktir (`app.db.base.TenantBase`).

---

## 1. Genel Bakış

Üretim modülü, bir mamul (finished good) için **reçeteye (BOM) dayalı üretim emri** açar, emri **serbest bırakır (release)**, kalan bileşen ihtiyaçlarını **alt üretim emri** ya da **satınalma talebi (SAT)** olarak türetir, üretimi **teyit eder (confirm)** ve teyitte **stok hareketlerini** (bileşen çıkış 261 + mamul giriş 131) otomatik basar.

Temel akış zinciri:

1. **Kaynak**: Manuel (`MANUAL`) veya satış siparişi (`SALES_ORDER`). Satış siparişi onayı / ihtiyaç planı üretim emirlerini otomatik açabilir.
2. **PLANNED** → emir + BOM bileşen snapshot + (tam sayı plan için) birim barkodları oluşur.
3. **RELEASED** → release sırasında MRP: kritik bileşen yeterlilik kontrolü + alt üretim/SAT türetme.
4. **PARTIALLY_CONFIRMED / COMPLETED** → confirm ile 261/131 stok hareketi + birim barkod teyidi.
5. **Storno** (`confirm-reversal`) → 262/132 ters hareket, emir `RELEASED`'a döner.
6. **İş merkezi + sonlu kapasite çizelgeleme** (ÜR-7): `work_centers` + `production_schedules`.

Çok seviyeli üretim emri patlatması (mamul → yarı mamul → hammadde) **emir tarafında gerçekten var** (`_expand_child_production_orders`, döngü koruması `_MAX_PLAN_DEPTH=30`).

Ana servis: `app/services/production_service.py` (1784 satır).

---

## 2. Veri Modeli

`app/models/production/`. Belge no üretimi: `URE-{yıl}-{sıra}` (`_next_order_no`, `production_service.py:70-75`).

### 2.1 `ProductionOrder` (`production_order.py` — tablo `production_orders`)

| Alan | Tip | Not |
|---|---|---|
| `id` | UUID PK | |
| `order_no` | String(40), **unique** | `URE-2026-000001` formatı |
| `barcode_token` | String(32), **unique** | Emir barkodu (12 deneme rastgele hex) |
| `source_type` | String(20) | `MANUAL` / `SALES_ORDER` |
| `source_sales_order_id` | UUID FK→sales_order_headers | `ondelete=SET NULL` |
| `source_sales_order_line_id` | UUID FK→sales_order_lines | `ondelete=SET NULL` |
| `material_id` | UUID FK→material_master | Üretilen mamul; `ondelete=RESTRICT` |
| `bom_header_id_snapshot` | UUID FK→bom_headers | **Reçete snapshot'ı** (emir anındaki etkin BOM) |
| `planned_quantity` | Numeric(18,4) | Planlanan miktar |
| `confirmed_quantity` | Numeric(18,4) | Teyit edilen iyi-ürün toplamı |
| `scrap_quantity` | Numeric(18,4) | Fire/ıskarta toplamı (ÜR-6) |
| `status` | String(30) | varsayılan `PLANNED` |
| `priority` | Integer | varsayılan 0 |
| `target_date` | Date | Tek tarih (rota/zaman yok) |
| `warehouse_id` | UUID FK→warehouses | Tüm bileşen/mamul hareketleri **bu tek depoda** |
| `notes` | Text | |
| `created_by`, `released_at`, `completed_at` | | |
| `parent_production_order_id` | UUID FK→self (SET NULL) | Çok seviyeli ağaç |
| `root_production_order_id` | UUID FK→self (SET NULL) | Kök emir |
| `production_level` | Integer | 0=kök |
| `sales_order_document_no_snapshot` | String(64) | Satış belge no snapshot |
| `sales_order_line_no_snapshot` | Integer | Satış satır no snapshot |

İlişkiler: `components` (cascade delete-orphan), `confirmations` (cascade), `units` (cascade), `parent_order` / `child_orders` (self-referans).

### 2.2 `ProductionOrderComponent` (`production_order_components`)

BOM **bileşen snapshot'ı** (yaprak değil, BOM'un 1. seviye satırları). Unique: (`production_order_id`, `line_number`).

| Alan | Not |
|---|---|
| `component_material_id` | FK→material_master (RESTRICT) |
| `required_quantity` | Numeric(18,4); plan miktarına göre hesaplı |
| `issued_quantity` | Teyitle artan fiili çıkış |
| `unit_of_measure_id` | Bileşenin stok birimi |
| `scrap_rate` | Numeric(9,4); BOM satırından gelen **girdi firesi** (% fazla tüketim) |
| `is_critical` | Boolean; release'te yeterlilik kontrolü yapılan bileşen |
| `note` | |

### 2.3 `ProductionOrderUnit` (`production_order_units`)

Mamul birim takibi/barkodu. Unique: (`production_order_id`, `unit_index`) ve `barcode_value` (global unique). Barkod: `URE-...-001` (`_format_unit_barcode`). `status`: `PENDING`/`CONFIRMED`. `quantity` varsayılan 1.

**Not:** birimler yalnızca `int(planned_quantity)` adedince üretilir (`_sync_units_for_order`, `:463-490`), üst sınır `_MAX_UNITS_PER_ORDER=10000`. Ondalık plan (örn. 10.5) → 10 birim.

### 2.4 `ProductionConfirmation` (`production_confirmations`)

Her teyit kaydı: `quantity`, `note`, `created_by`, `created_at`. Stornoda silinir.

### 2.5 `ProductionSchedule` (`production_schedules`) — ÜR-7

Bir emrin tek iş merkezine ataması. Unique: `production_order_id` (**emir başına tek çizelge**). `work_center_id` (RESTRICT), `scheduled_start`, `scheduled_end`, `planned_load`.

### 2.6 `WorkCenter` (`work_centers`) — ÜR-7

`code` (unique), `name`, `daily_capacity` (Numeric(18,4), birim/gün), `description`, `is_active`. Rota/operasyon/vardiya **yok**, yalnızca günlük adet kapasitesi.

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Üretim emri durum makinesi

| Durum | Anlamı | Geçiş kuralı (servis) |
|---|---|---|
| `PLANNED` | Açıldı, henüz serbest değil | Oluşturmada varsayılan. Yalnız bu durumdan release edilebilir (`release_order`, `:1380`) |
| `RELEASED` | Serbest; alt ihtiyaçlar işlendi | `release_order` PLANNED→RELEASED (`:1415`). Storno da buraya döndürür (`:1598`) |
| `PARTIALLY_CONFIRMED` | Kısmen teyitli | confirm sonrası `confirmed < planned` ise (`:1558`) |
| `COMPLETED` | Tam teyitli | confirm sonrası `confirmed >= planned` ise (`:1554-1556`) |
| `CANCELLED` | İptal | `cancel_order`; yalnız `confirmed_quantity == 0` ve durum `COMPLETED` değilse (`:1643-1648`) |

Notlar:
- `release_order` confirm verilmiş emir için "Yalnızca planlı emirler serbest bırakılabilir" der; `RELEASED`'dan tekrar release **yok**.
- confirm `CANCELLED`/`COMPLETED` emirde reddedilir (`:1506-1509`).
- `cancel_order`: teyit girmişse 400, tamamlanmışsa 400. **PLANNED ve RELEASED iptal edilebilir** (teyit yoksa).
- Eşzamanlılık: `release_order`/`confirm_order`/`cancel_order`/`reverse` `get_by_id_with_children(..., for_update=True)` ile **satır kilidi** alır (ÜR-2 düzeltmesi, repo `:35-37`).

### 3.2 Bileşenler reçeteden nasıl türer (BOM snapshot)

`_build_components_for_bom` (`:417-461`):
- BOM **header + 1. seviye satırları** okunur (yaprak patlatma değil; alt üretim ayrı emirle ele alınır).
- `factor = planned_quantity / header.base_quantity` (base_quantity 0 ise 400).
- Her satır için: `need = factor × line.quantity × (1 + scrap_rate/100)`, 4 hane quantize.
- Birim = bileşenin `stock_unit_of_measure_id` ya da `base_unit_of_measure_id`; ikisi de yoksa 400.
- `bom_header_id_snapshot` emre yazılır → **BOM sonradan değişse emir etkilenmez** (doğru ERP davranışı).

### 3.3 Teyit (confirmation) — `confirm_order` (`:1496-1572`)

- Miktar: `unit_barcode` verilirse o birimin miktarı (=1), yoksa `body.quantity`; `qty > 0` zorunlu.
- **Fazla teyit engeli**: `qty > (planned − confirmed)` → 400 "Teyit miktarı kalanı aşamaz" (`:1526`).
- **Kısmi teyit**: desteklenir → `PARTIALLY_CONFIRMED`.
- **Durum kapısı (2026-06-29 fix)**: teyit yalnız `RELEASED`/`PARTIALLY_CONFIRMED` emirde yapılır; `PLANNED` emir doğrudan teyit edilirse 400 ("önce release"). Böylece release MRP'si + kritik bileşen kapısı baypas edilemez. `bulk_confirm_remaining` PLANNED'ı sessizce atlar.
- **Stok yeterlilik kapısı** (`_post_confirm_movements`, `:1428-1494`): her stok yönetimli bileşen için `available = on_hand − reserved`; `available < need` ve `allow_negative_stock` değilse **409** (üretim teyidi durur). Yani stok yetersizse mamul üretilemez.
- Stok yönetimi kapalı bileşen ve kapalı mamul hareket basmaz (`stock_management_enabled` kontrolü).
- **Fire (ÜR-6, 2026-06-29 fix)**: `scrap_quantity` kaydedilir. **261 bileşen tüketimi `good + scrap` üzerinden basılır** (fire üretmek için de hammadde harcanır → stok doğru düşer); 131 mamul girişi yalnız iyi-ürün (`finished_qty`) kadar. B4 üst sınırı artık **kümülatif**: `toplam fire > planned_quantity` → 400 (teyit-başına değil).
- Birim barkod verilmişse ilgili `ProductionOrderUnit` → `CONFIRMED` + `confirmed_at`/`confirmed_by`.
- `confirm_unit_by_barcode` (`:781-802`): barkod PENDING değilse 400; emri bulup miktarı=birim qty ile `confirm_order` çağırır.
- `bulk_confirm_remaining` (`:1615-1637`): listedeki her açık emir için kalanı teyit eder; uygunsuzları **sessizce atlar** (gerekçe dönmez).

### 3.4 Geri alma / Storno (ÜR-5) — `reverse_confirmations` (`:1574-1613`)

- Yalnız `PARTIALLY_CONFIRMED`/`COMPLETED` ve `confirmed_quantity > 0` için.
- `StockService.reverse_production_movements` ile **262** (bileşen iadesi) + **132** (mamul çıkışı) basar; aynı `reference_id` altındaki ters çevrilmemiş 261/131 hareketleri eşler (`stock_service.py:352-395`).
- Mamul zaten satıldı/sevk edildiyse 132 eldeki yetersizlikten **409** ile durur.
- Emir `RELEASED`'a döner; `confirmed_quantity`/`scrap_quantity`/`issued_quantity`→0, confirmation kayıtları silinir, CONFIRMED birimler PENDING'e döner.

### 3.5 Çizelgeleme / iş merkezi kapasitesi (ÜR-7) — `schedule_order` (`:1723-1765`)

- Emri bir aktif iş merkezine **ileri (forward) sonlu-kapasite** çizelgeler.
- `_day_loads`: emir miktarını günlük kapasiteye böler (her gün `cap`, son gün kalan).
- `_existing_loads_for_wc`: aynı iş merkezindeki diğer çizelgelerin günlük yükünü toplar.
- Herhangi bir günde `mevcut_yük + emir_yükü > cap` ise → **409 "İş merkezi kapasitesi aşıldı"**.
- `work_center_load`: tarih aralığında günlük yük/kapasite/uygun.
- **Sınırlamalar (önemli):** Rota/operasyon/zaman dilimi yok; kapasite yalnız "adet/gün". Çizelgeleme confirm/release ile **bağlı değil** — çizelge ayrı bir kayıt; teyit ve stok hareketleri çizelgeyi dikkate almaz. Çizelge emir başına tek (unique). Bu nedenle QA notlarında ÜR-7 "v1" olarak işaretli.

---

## 4. API Yüzeyi

Prefix `/api/v1/production` (`router.py:80`), iş merkezleri `/api/v1/production/work-centers` (`router.py:75-76`). Tümü `get_current_user` ile korunur.

### Üretim emirleri (`production_orders.py`)

| Metot | Yol | İşlev |
|---|---|---|
| GET | `` | Emir listesi (status, sales_order_id filtreli) |
| POST | `` | Manuel emir oluştur (`create_manual`) |
| GET | `/by-barcode/{token}` | Emir barkodu ya da birim barkodu ile |
| GET | `/by-order-no/{order_no}` | Emir no ile detay |
| GET | `/sales-order/{sales_order_id}/plan` | Satış siparişi üretim planı ağacı |
| POST | `/confirm-unit` | Birim barkodu ile teyit |
| POST | `/plan-from-sales-order/{sales_order_id}` | Siparişten plan çalıştır |
| POST | `/bulk-confirm-remaining` | Toplu kalan teyidi |
| GET | `/planned-sales-orders` | Satış kaynaklı planlı emir listesi (varsayılan PLANNED; filtreler: status/sales_order_id/document_no/material/target_date) |
| POST | `/planned-sales-orders/release` | Toplu serbest bırakma (savepoint'le emir başına) |
| GET | `/{order_id}` | Detay |
| POST | `/{order_id}/release` | Serbest bırak + MRP |
| POST | `/{order_id}/confirm` | Teyit (quantity / scrap_quantity / unit_barcode) |
| POST | `/{order_id}/schedule` | İş merkezine çizelgele (ÜR-7) |
| POST | `/{order_id}/confirm-reversal` | Teyit storno (ÜR-5) |
| POST | `/{order_id}/cancel` | İptal |

### İş merkezleri (`work_centers.py`)

| Metot | Yol | İşlev |
|---|---|---|
| POST | `` | İş merkezi oluştur (kod unique → 409) |
| GET | `` | Liste |
| PATCH | `/{work_center_id}` | Güncelle |
| GET | `/{work_center_id}/load` | `date_from`–`date_to` günlük yük |

Tüm yanıtlar `APIResponse` zarfı (`data`/`message`).

---

## 5. Modüller-Arası Kontratlar (EN ÖNEMLİ)

### 5.1 GELEN

- **BOM (reçete)** — `BomHeaderRepository.get_active_for_material` ile etkin (`ACTIVE` + `is_active`) BOM zorunlu; yoksa emir açılmaz. Bileşen satırları `BomLineRepository.list_by_bom`. BOM emir anında `bom_header_id_snapshot` olarak **dondurulur**.
- **Malzeme (material_master)** — Mamul `procurement_type` ∈ {`PRODUCTION`, `BOTH`} olmalı. `bundle_type == DYNAMIC` mamuller üretim akışına **giremez** (`_validate_finished_for_production`, `:499-506`). Pasif/üretime kapalı malzeme `assert_material_usable(mat, "production")` ile engellenir.
- **İş merkezi (work_center)** — çizelgeleme için aktif + `daily_capacity > 0`.
- **Stok (StockService)** — bileşen bakiyesi (`fetch_balance_entity`: on_hand/reserved) release ve confirm yeterlilik kontrolünde okunur.

### 5.2 GİDEN — Teyit → STOK (otomatik)

`confirm_order` → `_post_confirm_movements` → `StockService.apply_internal_movements` (tek `reference_id = order.id`, atomik):
- **261** bileşen çıkış: her stok yönetimli bileşen için `need = required_quantity × (finished_qty / planned_quantity)`.
- **131** mamul giriş: stok yönetimli mamul için `finished_qty` kadar, mamul stok biriminde.
- `reference_type = "PRODUCTION_ORDER"`, `bom_header_id` snapshot taşınır.
- **Otomatik mı?** Evet — teyit anında, manuel stok girişi gerekmez.
- **Stok yetersizse?** `available < need` ve `allow_negative_stock` false → **409**, teyit reddedilir, hiçbir hareket basılmaz (üretim engellenir). `allow_negative_stock=true` ise eksiye düşülür.
- Storno → 262/132 (yukarıda 3.4).

### 5.3 GİDEN — Release → alt üretim / SAT (MRP)

`release_order` → `_plan_release_requirements_for_order` (`:1053-1372`), her bileşen için:
- `route_production` (PRODUCTION/BOTH + etkin alt-BOM) → **alt üretim emri** açar; ancak **satış siparişi/satırı bağı yoksa skip** (manuel çok seviyeli üretim desteklenmez).
- `route_purchase` (PURCHASE veya BOTH+alt-BOM yok) → açık miktarı **satınalma talebine (SAT)** toplar; `PurchaseRequisitionService.create_draft` + `submit`.
- Her bileşen için `requirements[]` döndürülür: `action` = covered / child_production_order / purchase_requisition / skipped (şeffaf çıktı).
- Release öncesi yalnız **kritik (is_critical) bileşen** için yeterlilik kontrolü → yetersiz + negatif izin yok → 409.

### 5.4 Satış ihtiyaç planı (sales_requirement_plan) → üretim emri

Evet, üretiyor. `sales_requirement_plan_service.py`:
- `:516` `plan_from_sales_order` (satır=NORMAL, açık miktar) ile kök emirleri açar; ardından `:517` `ensure_orders_for_sales_requirement_production_lines` ile PRODUCTION kovasındaki açıkları kapatır; `:524` `assert_requirement_production_quantities_met` ile gereken üretim emirleri oluşmadıysa **400** atar.
- `plan_from_sales_order` (`:804-912`): NORMAL satırlar; `procurement_type` üretim, etkin BOM, açık miktar > 0 zorunlu. Aynı satış satırı için **açık kök emir varsa atlar** (`list_open_root_for_sales_line`). Plan = açık sipariş miktarı (mamul stoğuna göre atlama yok). Kök sonrası `_expand_child_production_orders` ile çok seviyeli patlatma.
- Satış siparişi iptal/değişiminde: `_cancel_planned_production_for_sales_order` yalnız **PLANNED + teyitsiz** emri iptal eder (`sales_order_service.py:1212-1222`) — **RELEASED emir ve bağlı alt-emir/SAT temizlenmez** (orphan riski, bkz. §6).

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

Kaynak: `docs/qa/sistem-zayif-yonler.md` (2026-06-27) + kod doğrulaması.

| # | Bulgu | Önem | Durum (kaynak) |
|---|---|---|---|
| ÜR-1 | Release'te bileşen stoğu **rezerve edilmiyor** → planlamada çift tahsis görüntüsü | Yüksek→düşük | 🟢 Yeniden sınıflandı: confirm'de `available` kapısı (`production_service.py:1457`) stok eksiye düşürmüyor; rezervasyon opsiyonel iyileştirme |
| ÜR-2 | Release/confirm satır kilidi yoktu → eşzamanlılık yarışı | Yüksek | ✅ Düzeltildi (`with_for_update`, repo `:35-37`) |
| ÜR-3 | Üretim teyidi satış satırı `delivered_quantity`'sine **dokunmuyor**; teslimat otomatik tetiklenmiyor | Yüksek→tasarım | 🟢 "Üret-stokla, ayrı teslim et" deseni; geri besleme yok |
| ÜR-4 | İhtiyaç planında **çok seviyeli MRP patlatması yok** (tek seviye); net hammadde ihtiyacı ancak release'te hesaplanır | Yüksek | ⏸ Ertelendi |
| ÜR-5 | Teyit storno/geri alma | Orta | ✅ Düzeltildi (`confirm-reversal`, 262/132) |
| ÜR-6 | Üretim firesi/yield kaydı | Orta | ✅ Düzeltildi (`scrap_quantity`) |
| ÜR-7 | Kapasite/çizelgeleme | Düşük→v1 | ✅ v1 (work_center + sonlu kapasite); rota/operasyon/zaman yok |

2026-06-29 QA düzeltmeleri (working tree):
- **ÜR-6 fire→stok**: fire bileşen tüketimine yansıtıldı (`good+scrap` ile 261), kümülatif fire bağı eklendi. Regresyon testi: `tests/test_production_scrap_consumption.py`.
- **Re-approve çift emir**: `_sum_open_planned_qty_for_sales_line_material` artık COMPLETED emirleri "karşılanmış" sayar (yalnız CANCELLED hariç) → tamamlanmış üretim sonrası plan re-approve'da ikinci emir açılmaz.
- **PLANNED teyit baypası**: `confirm_order` PLANNED'ı reddeder (release zorunlu).
- **Sipariş iptalinde orphan**: `_cancel_planned_production_for_sales_order` artık PLANNED **+ RELEASED** (teyitsiz) kök/alt emirleri iptal eder; SAT temizliği zaten arkadan çağrılıyor.

Ek orta/düşük bulgular (kod doğrulamalı):
- **Sipariş iptalinde orphan**: ✅ düzeltildi (yukarı); kalan: teyitli ağaç manuel storno gerektirir.
- **Çoklu depo körlüğü**: tüm yeterlilik/261 hesabı yalnız `order.warehouse_id`'de (`:697,1111,1453`); başka depodaki stok görülmez → gereksiz alt-emir/SAT, teyitte 409.
- **Manuel emirde alt üretim açılmaz**: `route_production` satış bağı yoksa skip (`:1144-1160`) → manuel çok seviyeli üretim desteklenmez.
- **Ondalık birim**: `_sync_units_for_order` `int(qty)` (`:467`); 10.5 plan → 10 birim barkodu.
- **`bulk-confirm-remaining` sessiz atlama**: gerekçe dönmez (`:1615-1637`).
- **Çizelge ↔ üretim ayrık**: `production_schedules` confirm/release ile senkron değil; çizelge silme/yeniden hesap kuralı **DOĞRULANMALI**.

---

## 7. Test Girdileri & Edge Case'ler

QA betikleri: `docs/qa/scripts/ofu_planned_production_probe.py` (ÜR-1/3/5/6 canlı), `docs/qa/scripts/ofu_capacity_scheduling_test.py` (ÜR-7 9/9). Hesap: `test@ofu.com` / `Ofu2026!Demo`.

Önerilen kapsam:
1. **BOM yok / pasif BOM** → emir açma 400 ("etkin BOM yok").
2. **Dinamik paket mamul** → 400 (üretim akışı kullanılamaz).
3. **Pasif/üretime kapalı malzeme** → `assert_material_usable` 400.
4. **Fazla teyit**: `quantity > kalan` → 400.
5. **Kısmi teyit** → `PARTIALLY_CONFIRMED`; toplam = planlanan → `COMPLETED`.
6. **Stok yetersiz teyit** (allow_negative_stock=false) → 409; hiçbir 261/131 basılmamalı (atomiklik).
7. **Fire üst sınırı (B4)**: `scrap_quantity > planned_quantity` → 400.
8. **Storno**: COMPLETED emir → 262/132, RELEASED'a dönüş; mamul satıldıysa 132 → 409.
9. **Ondalık plan** (10.5) → birim barkod sayısı = 10 (tasarım bilinen sınır).
10. **Çizelge kapasite aşımı**: aynı iş merkezine üst üste plan → 409.
11. **Eşzamanlı release/confirm** (kilit testi): çift alt-emir/çift 261/131 olmamalı.
12. **Manuel emir + satış satırı bağı**: satır NORMAL değilse / RETURN siparişse / malzeme uyuşmazsa / açık miktar < plan → 400.
13. **Çoklu depo**: bileşen başka depoda → gereksiz SAT/teyitte 409 (bilinen körlük).
14. **Satış siparişi iptali** RELEASED üretim emriyle → orphan kalır (bilinen).
15. **Multi-tenant izolasyon**: başka tenant emrine/iş merkezine erişim engellenmeli (TenantBase).

---

## 8. Kaynak Dosyalar

Backend modeller:
- `ERP-Backend/backend/app/models/production/production_order.py`
- `ERP-Backend/backend/app/models/production/production_order_component.py`
- `ERP-Backend/backend/app/models/production/production_order_unit.py`
- `ERP-Backend/backend/app/models/production/production_confirmation.py`
- `ERP-Backend/backend/app/models/production/production_schedule.py`
- `ERP-Backend/backend/app/models/production/work_center.py`

Backend servis / repo / şema / API:
- `ERP-Backend/backend/app/services/production_service.py`
- `ERP-Backend/backend/app/repositories/production_order_repository.py`
- `ERP-Backend/backend/app/schemas/production.py`
- `ERP-Backend/backend/app/schemas/production_scheduling.py`
- `ERP-Backend/backend/app/api/v1/production_orders.py`
- `ERP-Backend/backend/app/api/v1/work_centers.py`
- `ERP-Backend/backend/app/api/v1/router.py` (prefix kayıtları)

Entegrasyon noktaları:
- `ERP-Backend/backend/app/services/stock_service.py` (`apply_internal_movements`, `reverse_production_movements`, `fetch_balance_entity`)
- `ERP-Backend/backend/app/services/sales_requirement_plan_service.py` (`:421,516-524`)
- `ERP-Backend/backend/app/services/sales_order_service.py` (`:1212-1222` iptal)
- `ERP-Backend/backend/app/services/bom_service.py`, `purchase_requisition_service.py`

Frontend:
- `ERP-Frontend/src/features/production/services/productionApi.ts`
- `ERP-Frontend/src/features/production/{components,utils}/`
- `ERP-Frontend/src/app/(dashboard)/dashboard/production/` (page'ler: `planlama`, `terminal`, `toplu-teyit`, `satis-talepleri`, `satis-planli-emirler`, `uretim-planlama`, `emir/[orderNo]`, `yeni`)

QA:
- `docs/qa/sistem-zayif-yonler.md`
- `docs/qa/scripts/ofu_planned_production_probe.py`, `docs/qa/scripts/ofu_capacity_scheduling_test.py`
- `docs/qa/surec-entegrasyon-test-raporu.md`
