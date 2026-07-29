# QA Bilgi Tabanı — Malzeme (Materials)

> Kaynak: koddan doğrulanmış (2026-06-29). "DOĞRULANMALI" etiketi, kodda kesin kanıt bulunamayan / çalışma anında test edilmesi gereken noktalardır.

## 1. Genel Bakış

Malzeme modülü, SAP MARA/MARC/MBEW benzeri bir **malzeme ana verisi** katmanıdır. Tek bir geniş `material_master` tablosu (temel + genişletilmiş ana veri) çevresinde, ona bağlı yardımcı varlıklar bulunur.

**Kapsadığı varlıklar (tablolar):**
- `material_master` — malzeme kartı (ana tablo, ~100 alan)
- `material_groups` — hiyerarşik malzeme grubu (parent-child)
- `material_suppliers` — malzeme ↔ tedarikçi (partner) ataması
- `material_customers` — malzeme ↔ müşteri kodu/ad eşlemesi
- `material_alternatives` — alternatif/muadil malzeme
- `material_branches` — malzemenin şube kapsamı (çoklu şube)
- `material_warehouses` — malzemenin depo kapsamı (model: `material_warehouse.py`)
- `material_price_history` — birim fiyat geçmişi (manuel + otomatik olay)
- `material_import_jobs` — toplu içe aktarma arka plan işleri (ARQ/Redis)
- `units_of_measure` — ölçü birimi (T006 benzeri)
- `unit_of_measure_conversions` — birim dönüşümü (global veya malzemeye özel)
- `withholding_code_settings` — kiracı başına etkin tevkifat kodları

**Ana ekranlar (frontend):**
- Malzeme listesi / liste-yedek (`materials/liste`, `materials/malzemeler`)
- Yeni malzeme sihirbazı (`materials/yeni` → `MaterialCreateWizard.tsx`)
- Malzeme düzenleme (`materials/duzenle/[id]` → `MaterialForm.tsx`)
- Paket / set kartı sihirbazı (`materials/paketler/yeni` → `PackageMaterialWizard.tsx`)
- Toplu içe aktarma (`materials/toplu-aktarim` → `MaterialBulkImportScreen.tsx`)
- Gruplar (`materials/gruplar`), Paket & Reçete, Mal kabul, Depolar

---

## 2. Veri Modeli

**Multi-tenant scoping — TÜM tablolar `TenantBase`'den türer.** `app/db/base.py`: `TenantBase` şema belirtmez; çalışma anında `SET search_path TO "<schema>", public` ile kiracı şemasına yönlendirilir (schema-per-tenant). **Önemli sonuç:** `tenant_id` kolonu YOKTUR; tüm benzersizlik kısıtları **kiracı şeması içinde** uygulanır (bir tenant'ın kodu başka tenant'ı etkilemez). İçe aktarma worker'ı da `SET search_path` ile çalışır (`material_import_job_service.py:91`).

### material_master (`material_master.py`)
- **PK:** `id` (UUID)
- **Benzersizlik:** `UniqueConstraint("material_number")` → `uq_material_master_number` (kiracı şeması içinde tekil malzeme no)
- **Zorunlu (NOT NULL):** `material_number(40)`, `name(200)`, `material_type(40)`, `procurement_type(40)`, `base_unit_of_measure_id`, `purchase_price`(def 0), `sales_price`(def 0), `currency`(def TRY), `vat_rate`(def 20), `special_consumption_tax_rate`(def 0)
- **e-Fatura vergi kodları (nullable) — YENİ 2026-07-25:** `special_consumption_tax_code(10)` (GİB ÖTV vergi türü kodu; `app.core.otv_codes` kataloğu — 0071/9077/0073/0075/0076/0077/0074) ve `withholding_tax_code(10)` (KDV tevkifat kodu). Satış faturası satırına **snapshot**'lanır ve e-Fatura UBL'inde ÖTV/tevkifat üretimini sürükler. **Kural (`MaterialCreate`):** `special_consumption_tax_rate > 0` iken `special_consumption_tax_code` **zorunlu** (aksi halde faturalar POST olur ama e-Fatura üretiminde kod eksikliği 400 verir → kalıcı "gönderilemez fatura" tuzağı). *Kaynak: `schemas/material.py` `validate_otv_rate_requires_code_create`.*
- **FK ilişkileri:**
  - `material_group_id` → `material_groups.id` (ondelete SET NULL, nullable)
  - `base/purchase/sales/stock_unit_of_measure_id` → `units_of_measure.id` (base zorunlu, diğerleri nullable)
  - `default_warehouse_id` → `warehouses.id` (ondelete SET NULL, nullable)
- **Hesaplanan/türetilen alanlar (karttan girilmez):** `last_purchase_unit_price`, `last_purchase_at`, `average_purchase_unit_price` — mal kabul (GR) sonrası güncellenir.
- **Blok bayrakları:** `is_active`, `purchase_blocked`, `sales_blocked`, `production_blocked`, `discontinuation_date` (durum makinesi için bkz. §3).
- **Geniş ek alan grupları:** fiziksel (ağırlık/hacim/boyut), gümrük/menşei (GTİP, country_of_origin), raf ömrü/depolama, kalite (inspection/tolerance), ABC/XYZ, görsel/döküman (JSONB), GL hesapları (JSONB), paket/set (`bundle_type`, `assembly_duration`).

### material_groups (`material_group.py`)
- **PK:** `id`; **Benzersizlik:** `code(20)` `unique=True` (sütun düzeyi)
- **Zorunlu:** `code`, `name`
- **FK:** `parent_id` → kendine (`material_groups.id`, SET NULL) — hiyerarşi
- Tenant: `TenantBase` (şema bazlı)

### units_of_measure (`unit_of_measure.py`)
- **PK:** `id`; **Benzersizlik:** `code(10)` `unique=True`
- **Zorunlu:** `code`, `name`
- `is_system` (bool) — sistem birimleri salt-okunur (bkz. §3). `international_code` opsiyonel.
- **Önemli:** Birimde **boyut/kategori (ağırlık/hacim/uzunluk) alanı YOK** → dimensional cross-validation için temel yok (bkz. §6).

### unit_of_measure_conversions (`unit_of_measure_conversion.py`)
- **PK:** `id`; **Benzersizlik:** `UniqueConstraint("material_id","from_unit_id","to_unit_id")` → `uq_uom_conversion_material_from_to`
- `material_id` **nullable** → NULL ise global dönüşüm, dolu ise malzemeye özel (MARM benzeri)
- **Zorunlu:** `from_unit_id`, `to_unit_id`, `numerator`; `denominator` def 1
- FK: from/to → `units_of_measure.id`; material → `material_master.id` (CASCADE)

### material_suppliers (`material_supplier.py`)
- **Benzersizlik:** `(material_id, partner_id)` → `uq_material_supplier_pair`
- FK: `material_id` → `material_master` (CASCADE), `partner_id` → `partners` (CASCADE)
- `is_preferred`, `supplier_material_code`, `supplier_price`, `currency`(TRY), `min_order_quantity`, `supplier_lead_time_days`

### material_customers (`material_customer.py`)
- **Benzersizlik:** `(material_id, partner_id)` → `uq_material_customer_pair`
- **Zorunlu:** `customer_material_code(60)`; FK CASCADE her ikisinde

### material_alternatives (`material_alternative.py`)
- **Benzersizlik:** `(material_id, alternative_material_id)` → `uq_material_alternative_pair`
- `priority`(def 0), `substitution_mode` `EQUIVALENT|SUPERSEDED`(def EQUIVALENT)
- İki FK de `material_master` (CASCADE)

### material_branches (`material_branch.py`)
- **Benzersizlik:** `(material_id, branch_id)` → `uq_material_branch`
- Sadece eşleme tablosu (timestamp yok). FK CASCADE.

### material_price_history (`material_price_history.py`)
- **Zorunlu:** `material_id`, `effective_date`, `unit_price`, `currency`(TRY), `source`(MANUAL), `entry_kind`(manual_form)
- `source`: `MANUAL|PURCHASE_RECEIPT|SALE|IMPORT`; `entry_kind`: `manual_form|material_card_purchase|material_card_sales|purchase_receipt_line|sales_delivery_line|sales_invoice_line`
- `moving_average_unit_price` — mal kabul sonrası hareketli ortalama snapshot. `partner_id` → partners (SET NULL).
- **Append-only** (silme ucu yok).

### material_import_jobs (`material_import_job.py`)
- `status`(pending/running/completed/failed), `mode`(skip_errors/all_or_nothing), `payload_json`/`result_json` (JSONB), ilerleme sayaçları.

### withholding_code_settings (`withholding_code_setting.py`)
- **PK:** `code(10)` (kompozit/tek kolon PK). `is_enabled`(def true). Statik katalogla (`app.core.withholding_codes`) birleştirilir.

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Zorunlu alanlar

**Backend (Pydantic `MaterialCreate`, `material.py`):**
- `material_number` (boş gönderilirse sunucu sıralı no atar — bkz. §3.4), `name`, `material_type`, `procurement_type`, `base_unit_of_measure_id`. Diğerlerinin makul default'ları var.

**Frontend (`MaterialCreateWizard.tsx`):** zorunlu işaretli (`required`) ve submit-engelleyen alanlar:
- Malzeme Adı (`name.trim()` boşsa "Malzeme adı zorunludur." :386)
- Temel Birim (boşsa "Temel birim zorunludur." :392)
- Görsel olarak `required`: Malzeme Türü, Malzeme No, Tedarik Tipi, KDV Oranı (UI işareti; submit guard'ı yalnız ad+temel birim için kesin doğrulandı).

### 3.2 Validation kuralları (şema)
- `material_type` ∈ {raw_material, semi_finished, finished_good, trading_good, service} (`inventory_constants.MaterialType`)
- `procurement_type` ∈ {purchase, production, both, none}
- `bundle_type` ∈ {DYNAMIC, STATIC} veya null
- `assembly_duration_unit` ∈ {HOUR, MINUTE, DAY}
- `package_type` ∈ {KOLI, PALET, VARIL, TORBA, DIGER}
- `inspection_type` ∈ {INCOMING, OUTGOING, BOTH}
- `abc_class` ∈ {A,B,C}; `xyz_class` ∈ {X,Y,Z}
- `country_of_origin` = ISO 3166-1 alpha-2 (2 harf)
- KDV oranları `normalize_and_validate_kdv_rate` ile (vat_rate / purchase_vat_rate / sales_vat_rate)
- **Üst sınırlar (MONKEY-1 fix):** `purchase_price`/`sales_price` `le=99999999999999.9999`; `lead_time_days` `le=2_147_483_647`; oran alanları `le=100`. Aşımda Pydantic 422 (DB taşması / 500 önlenir).
- **Model validator:** `all_branches=True iken branch_ids gönderilemez`; `storage_temperature_min <= max`; `humidity_min <= max`.
- **Birim dönüşümü:** `numerator>0`, `denominator>0`, `from_unit != to_unit` (şemada doğrulanıyor).
- **Ölçü birimi:** `code` sistem birim kodlarından (`SYSTEM_UOM_CODES`) biriyse oluşturulamaz; `is_system=True` birim güncellenemez (403).

### 3.3 Durum makinesi — bloklar ve geçişler

Malzemenin tek bir "status" alanı yoktur; **bağımsız bayraklar** kombinasyonu vardır. Hiçbiri tek başına kayıt oluşturmayı engellemez — **kullanım anında** `material_usage_guard.assert_material_usable` engeller (bkz. §5).

| Bayrak | Tip | Etki (kullanım katmanında) | Default |
|---|---|---|---|
| `is_active` | bool | False → hiçbir belgeye (satış/satınalma/üretim) eklenemez | true |
| `sales_blocked` | bool | True → satış belgelerine eklenemez | false |
| `purchase_blocked` | bool | True → satınalma belgelerine eklenemez | false |
| `production_blocked` | bool | True → üretim/BOM mamulüne eklenemez | false |
| `discontinuation_date` | date | `<= bugün` ise tüm bağlamlarda eklenemez | null |

**Geçişler:** Tümü `PATCH /materials/{id}` ile manuel set edilir. **Materyalin kendisinin silinmesi YOKTUR** (DELETE ucu yok) — yalnızca pasifleştirme (`is_active=false`). Aynı şekilde gruplar ve birimler için de DELETE yok (deaktive-only).

**SERVICE türü özel kuralı (`material_service.create/patch`):** `material_type == service` ise sunucu zorla `stock_management_enabled=False`, `batch_tracking_enabled=False`, `serial_tracking_enabled=False`, `allow_negative_stock=False`, `default_warehouse_id=None` yapar; depo ataması yapılmaz.

**Mevcut belge istisnası (edge raporu M1):** Pasifleşen malzemenin AÇIK siparişi teslim edilebilir (mevcut taahhüt korunur); yalnız YENİ belge engellenir.

### 3.4 Hesaplama / üretilen alanlar
- **Malzeme no üretimi (`next_suggested_material_number`):** kategoriye göre önek + 6 haneli sıra: HM- (raw_material), YM- (semi_finished), M- (finished_good), TM- (trading_good), H- (service), SP- (static_package), DP- (dynamic_package). Mevcut en büyük sıra +1. Boş `material_number` ile create edilirse bu fonksiyon çağrılır.
- **Fiyat geçmişi tetikleme (`material_service.patch`):** `purchase_price` veya `sales_price` değişirse `record_material_card_price_change` ile `material_price_history`'ye satır yazılır (entry_kind `material_card_purchase`/`material_card_sales`, source MANUAL). Değer **değişmediyse** yazılmaz (snapshot karşılaştırması). Mal kabul / satış hareketleri ayrı writer fonksiyonlarıyla yazar (`material_price_history_writer.py`).
- **default_warehouse normalizasyonu:** create/patch'te efektif varsayılan depo, `warehouse_ids` listesine göre düzeltilir; default listede yoksa listenin ilk depo'su atanır.
- **VAT geriye uyum:** `sales_vat_rate` set edilirse `vat_rate` de onunla güncellenir.

---

## 4. API Yüzeyi

Tüm uçlar `get_tenant_session` + `get_current_user` bağımlı (kimlik + tenant şeması). Yanıt zarfı `APIResponse`.

### Malzeme (`/api/v1/materials`, materials.py)
| METHOD path | Amaç |
|---|---|
| GET `/next-number?category=` | Sıradaki malzeme no önerisi |
| GET `` | Liste (skip/limit/bundle_type/bundles_only/procurement_type=virgüllü). **`is_active`/blok WHERE'de filtrelenmez** (bkz. §6) |
| GET `/{id}` | Tek malzeme + `branch_ids`+`warehouse_ids`+`movement_analytics` |
| POST `` | Oluştur (body `MaterialCreate`) |
| PATCH `/{id}` | Kısmi güncelle (`MaterialPatch`) |
| POST `/bulk` | Senkron toplu (≤500 satır) |
| POST `/bulk/jobs` | Asenkron toplu iş (ARQ; ≤20000 satır) |
| GET `/bulk/jobs/{job_id}` | İş durumu |
| POST/DELETE/GET `/{id}/image[/thumb]` | Görsel yükle/sil/getir (WEBP'e çevrilir, boyut sınırı, ETag) |
| GET/POST/DELETE `/{id}/alternatives[/{altId}]` | Alternatif yönetimi |
| GET/POST `/{id}/customer-codes` | Müşteri kodu (DELETE ucu yok) |
| GET/POST `/{id}/price-history` | Fiyat geçmişi (manuel ekleme) |

**NOT:** Malzeme için **DELETE ucu yoktur**.

### Tedarikçi (`material_suppliers.py`)
GET/POST `/materials/{id}/suppliers`, PATCH/DELETE `/materials/{id}/suppliers/{link_id}`.

### Gruplar (`material_groups.py`)
GET ``, GET `/{id}`, POST ``, PATCH `/{id}`. (DELETE yok)

### Birimler (`units_of_measure.py`)
GET ``, GET `/{id}`, POST ``, PATCH `/{id}`. (DELETE yok)

### Birim dönüşümleri (`uom_conversions.py`)
GET `` (material_id / global_only filtreli), GET `/{id}`, POST ``, PATCH `/{id}`. (DELETE yok)

### Tevkifat kodları (`withholding_codes.py`)
GET `` (statik katalog + DB is_enabled), PATCH `/{code}` (enable/disable).

### ÖTV vergi türü kodları (`app.core.otv_codes` — YENİ 2026-07-25)
Statik GİB kataloğu (7 kod: 0071/9077/0073/0075/0076/0077/0074); ayrı API ucu yok. Malzeme kartında
`special_consumption_tax_code` olarak seçilir (önyüz `features/materials/otvCodes.ts` sabiti backend'le birebir).
`schemas/material.py` `validate_otv_code_create/patch` katalog-dışı kodu 422 ile reddeder.

---

## 5. Modüller-Arası Kontratlar

### GİDEN (bu modül diğerlerini kısıtlar)
**`material_usage_guard.assert_material_usable(mat, context, line_label)`** (`material_usage_guard.py:27`) — pasif/bloklu/discontinue malzemenin belgeye eklenmesini reddeder (400). Belge servislerinin **satır-kabul** katmanında çağrılır:
- Satış: `sales_order_service.py:399, :832` (create+update); `sales_invoice_service.py:1549, :1622` (serbest fatura)
- Satınalma: `purchase_requisition_service.py:145, :268`; `purchase_order_service.py:148`; `purchase_receipt_service.py:224`
- Üretim/BOM: `production_service.py:506`; `bom_service.py:124`

**`assert_uom_for_material(mat, uom_id, line_label)`** (`material_usage_guard.py:62`) — satır biriminin malzemenin tanımlı birimlerinden (base/sales/purchase/stock) biri olduğunu doğrular.
- **Satış + satınalma + BOM satır-kabulünde çağrılıyor (2026-07-18 sonrası).** `sales_order_service.py:403,:836`; `purchase_requisition_service.py` (create+update); `purchase_order_service.py`; `purchase_receipt_service.py` (yalnız **PO'ya bağlı olmayan** standalone satırda — PO'lu satırda birim uyumu PO-satır eşitlik kontrolüyle zaten garanti); `bom_service._validate_lines` (bileşen). Kalıntı: üretim 261 tüketimi hâlâ dönüşümsüz (§6.3 notu).

**Malzeme silme/pasifleştirme kontrolü:** Malzeme silinemediği (DELETE ucu yok) için kullanımda-mı sorgusu yapan ayrı bir guard YOKTUR. Pasifleştirme serbesttir; koruma yalnızca tüketici tarafında (yeni belge eklenemez) uygulanır. Açık rezerv/stok varken pasifleştirmeyi engelleyen bir kontrol bulunamadı (DOĞRULANMALI; ilgili koruma stok sıfırlamada var — edge S3).

### GELEN (bu modül neye bağımlı)
- **Birimler:** `base/purchase/sales/stock_unit_of_measure_id` → `units_of_measure` (create/patch'te varlık doğrulanır)
- **Gruplar:** `material_group_id` (create/patch'te varlık doğrulanır)
- **Şube:** `branch_ids`/`all_branches` → `branches` (aktif şube doğrulanır; varsayılan şube `AccountingSetupService.get_default_branch`)
- **Depo:** `default_warehouse_id`/`warehouse_ids` → `warehouses` (aktif + malzemenin şube kapsamında olmalı)
- **Partner (cari):** tedarikçi ataması `partner.is_supplier` olmalı (`material_supplier_service.py:36`); müşteri kodu / fiyat geçmişi partner referansı.
- **Stok:** toplu içe aktarma açılış stoğu `StockService.post_movement` (561/562) çağırır; `movement_analytics` stok hareketlerinden türetilir.

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

1. **Birim dönüşüm tablosu hiçbir yerde TÜKETİLMİYOR (yüksek risk).** `unit_of_measure_conversions` CRUD'u var ama hiçbir servis (stok/satış/satınalma/üretim) miktar dönüşümü için bu tabloyu okumuyor (grep: yalnız `unit_of_measure_conversion_service.py` import ediyor). Farklı birimle girilen miktar otomatik dönüştürülmüyor. *Kaynak: kod taraması, `services/*.py`.*
2. **Dimensional (boyut) cross-validation yok.** `units_of_measure`'da boyut/kategori alanı yok; `assert_uom_for_material` yalnız **üyelik** (malzemenin tanımlı 4 biriminden biri mi) kontrol eder, gerçek boyut uyumu (KG vs LT) kontrol etmez. Üyelik kontrolü de yalnızca satışta çağrılır. *Kaynak: `material_usage_guard.py:62-82`; `surec-entegrasyon-qa` birim çapraz-doğrulama eksikliği.* (Not: edge raporu U1/U2 KG↔LT reddini doğruluyor — ancak bu, malzemede LT tanımlı olmamasından kaynaklı üyelik reddidir, gerçek dimensional kontrol değildir — DOĞRULANMALI hangi mekanizmanın tuttuğu.)
3. **`assert_uom_for_material` tutarsızlığı — ÇÖZÜLDÜ (2026-07-18, kısmi).** Guard artık satınalma talebi (create+update), satınalma siparişi, mal kabul (standalone satır) ve BOM bileşen satırlarında da çağrılıyor; doğrudan API ile boyut-uyumsuz birim artık 400 döner. **Kalıntı (AÇIK):** üretim 261 tüketimi (`production_service.py:1489`) BOM satır birimini dönüşümsüz kullanır; guard birimi malzemenin 4 tanımlı biriminden birine daraltır ama bu 4 birim kendi arasında boyut-uyumsuz olabilir (bkz. §6.1 dönüşüm tablosu tüketilmiyor). *Kaynak: grep `assert_uom_for_material`; QA `qa-malzeme-uom-guard-regresyon-2026-07-18`.*
4. **Pasif/bloklu malzeme engellemesi (P1-A) — ÇÖZÜLDÜ.** Eskiden hiçbir katmanda engellenmiyordu; `assert_material_usable` ile satış/satınalma/üretim satır-kabulüne eklendi, E2E 13/13 PASS. *Kaynak: `malzeme-test-analiz-2026-06-27.md` §6.1.*
5. **Liste API'si bloklu malzemeyi filtrelemez — KISMİ (2026-07-18).** `GET /materials` varsayılan olarak filtresiz döner (geriye uyum); artık opsiyonel **`usable_only=true`** ile `is_active=True` + `discontinuation_date` (null-veya-gelecek) filtresi uygulanır. **Bağlama özel bloklar (`sales/purchase/production_blocked`) bilinçli olarak filtrelenmez** — satır-kabul guard'ında zorlanır (istenirse `context=` param'ı sonraki iş). *Kaynak: `materials.py` list_materials; `material_repository.list_ordered`.*
6. **Açılış stoğu negatif (562) yazımı.** `MaterialBulkQueueItem.opening_quantity` negatif olabilir; negatif stok izni gerektirir, aksi halde stok guard reddeder (DOĞRULANMALI: toplu işte hangi hata mesajı). *Kaynak: `material_service.py:455-465`, `material.py:568`.*
7. **Frontend locale parse / Enter-submit / kaydedilmeyen alan (P1-B, P2) — ÇÖZÜLDÜ.** `parseDecimalFlexible`, Enter guard, ConfirmDialog eklendi. *Kaynak: rapor §6.3.*
8. **Sayısal taşma → 500 (MONKEY-1) — ÇÖZÜLDÜ.** Şema üst sınırları + global `DataError→400` kalkanı. *Kaynak: rapor §6.3.*
9. **Adlandırma kokusu (düşük):** `material_type` değeri `trading_good` (beklenen `trade_good` değil). *Kaynak: `sistem-zayif-yonler.md` G-4.*
10. **`bundle_type` ile `material_type` arasında çapraz-doğrulama yok.** Önek haritasında `static_package`/`dynamic_package` var ama `MaterialType` enum'unda yok; paket türü ayrı `bundle_type` alanından gelir — ilişki net değil (DOĞRULANMALI).
11. **Wizard `package_type` 422 (YÜKSEK) — ÇÖZÜLDÜ (2026-06-29).** `MaterialCreateWizard` dropdown'u Türkçe etiketi (`Çuval`/`Bidon`) ham değer olarak gönderiyordu, backend enum'una (`{KOLI,PALET,VARIL,TORBA,DIGER}`) takılıp 422 ile 5 adımlık formu reddediyordu. Düzeltme: dropdown artık `{value:enum,label:tr}` tutuyor. *Kaynak: `malzeme-qa-2026-06-29.md`; `MaterialCreateWizard.tsx:107-114`.*
12. **Wizard "Tedarikçi" adımı sahteydi (ORTA) — ÇÖZÜLDÜ (2026-06-29).** `DUMMY_SUPPLIERS` sabit listesi gösteriliyor, seçimler hiç gönderilmiyordu. Düzeltme: `getSuppliers()` ile gerçek tedarikçi (is_supplier+ACTIVE) yüklenir, kayıt sonrası `createMaterialSupplier` ile `material_supplier` API'ye yazılır (atama hatası malzemeyi geri almaz, uyarır). *Kaynak: re-test raporu; `MaterialCreateWizard.tsx`.*
13. **`withholding_tax_code` sunucu doğrulaması — ÇÖZÜLDÜ (2026-06-29).** Create+patch şemalarına `WITHHOLDING_CODE_BY_CODE` kataloguna göre doğrulama eklendi; geçersiz kod → 422. *Kaynak: `schemas/material.py` `validate_withholding_tax_code_*`.*
14. **Tam-sayı alan parse asimetrisi (DÜŞÜK) — ÇÖZÜLDÜ (2026-06-29).** `lead_time_days` (MaterialForm + wizard) ve wizard `units_per_package`/`shelf_life_days` artık `optionalIntString`/`intOrNull` (parseInt) kullanıyor; eski ham `Number()`/ondalık `num()` kalktı. *Kaynak: re-test raporu.*
15. **`material_suppliers` çoklu `is_preferred=true` — ÇÖZÜLDÜ (2026-07-18, uygulama seviyesi).** `material_supplier_service.create/patch` artık `is_preferred=True` set edildiğinde `_demote_other_preferred` ile malzeme başına diğer birincilleri False yapar. **Kalıntı (DÜŞÜK, AÇIK):** DB seviyesinde partial-unique kısıt yok → iki paralel istek teorik olarak ikisini de preferred yazabilir (tek-kullanıcı UI'da düşük olasılık; kesin garanti için `WHERE material_id AND is_preferred` partial index gerekir). *Kaynak: `material_supplier_service.py`.*

---

## 7. Test Girdileri & Edge Case'ler

**Geçerli oluşturma (minimal):**
```json
{ "material_number": "", "name": "Test Malzeme", "material_type": "raw_material",
  "procurement_type": "purchase", "base_unit_of_measure_id": "<uuid>" }
```
(boş `material_number` → `HM-000001` gibi atanır)

**Geçersiz / red beklenen:**
- `material_type: "trade_good"` → 422 (geçerli: trading_good)
- `procurement_type: "buy"` → 422
- Var olan `material_number` tekrar → `DuplicateRecordError` (409/400)
- `all_branches: true` + dolu `branch_ids` → 422
- `storage_temperature_min > max` / `humidity_min > max` → 422
- `country_of_origin: "TUR"` (3 harf) → 422
- `purchase_price: 1e309` → 422 (üst sınır, eski 500)
- Geçersiz `base_unit_of_measure_id` → 400 "Temel ölçü birimi bulunamadı."
- Birim dönüşümü `from_unit_id == to_unit_id` → 422; `numerator: 0` → 422
- Tedarikçi olmayan partner ataması → 400 "tedarikçi rolünde değil."
- Sistem birim kodu (`SYSTEM_UOM_CODES` içi) ile UoM create → 400 `SYSTEM_UOM_RESERVED_CODE`
- `package_type: "ÇUVAL"` / `"BIDON"` → 422 (katalog dışı; geçerli: KOLI/PALET/VARIL/TORBA/DIGER). UI artık enum kodu gönderdiği için tetiklenmez.
- `withholding_tax_code: "ZZZ"` (katalog dışı) → 422; `"601"`/`"610"` → kabul.
- `is_system=True` birim patch → 403

**Sınır / edge:**
- TR locale miktar `1.500,00`: frontend `parseDecimalFlexible` ile 1500'e çözülmeli (regresyon noktası)
- 5000 karakter not / emoji / SQL enjeksiyon string → parametreli sorgu nedeniyle zararsız (4xx veya metin olarak saklanır)
- KG malzemeye LT ile satış satırı → 400 (üyelik reddi)
- Pasif/sales_blocked malzeme satış siparişine → 400 (guard); aynı malzemenin AÇIK siparişi teslim edilebilir (M1)
- Toplu içe aktarma: `all_or_nothing` tek hatada tüm parti rollback; `skip_errors` satır bazlı savepoint

**Negatif (sürecin sağlam yönleri — edge raporu):** kendine transfer reddi, negatif miktar reddi, self-referans BOM reddi, rezervli stok sıfırlama reddi (S3 fix).

---

## 8. Kaynak Dosyalar

**Modeller:**
- `ERP-Backend/backend/app/models/inventory/material_master.py`
- `.../material_group.py`, `material_supplier.py`, `material_customer.py`, `material_alternative.py`, `material_branch.py`, `material_warehouse.py`, `material_price_history.py`, `material_import_job.py`
- `.../unit_of_measure.py`, `unit_of_measure_conversion.py`, `withholding_code_setting.py`
- `ERP-Backend/backend/app/db/base.py` (TenantBase)
- `ERP-Backend/backend/app/core/inventory_constants.py`

**Servisler:**
- `ERP-Backend/backend/app/services/material_service.py`
- `.../material_group_service.py`, `material_supplier_service.py`, `material_relation_service.py`, `material_usage_guard.py`, `material_image_service.py`, `material_import_job_service.py`, `material_price_history_writer.py`
- `.../unit_of_measure_service.py`, `unit_of_measure_conversion_service.py`, `withholding_code_service.py`

**API:**
- `ERP-Backend/backend/app/api/v1/materials.py`, `material_groups.py`, `material_suppliers.py`, `units_of_measure.py`, `uom_conversions.py`, `withholding_codes.py`

**Şemalar:**
- `ERP-Backend/backend/app/schemas/material.py`, `unit_of_measure_conversion.py`, `material_alternative.py`, `material_customer.py`, `material_price_history.py`, `material_supplier.py`, `material_group.py`, `unit_of_measure.py`, `withholding_code.py`

**Frontend:**
- `ERP-Frontend/src/features/materials/` (MaterialForm.tsx, MaterialCreateWizard.tsx, PackageMaterialWizard.tsx, MaterialBulkImportScreen.tsx, services/*)
- `ERP-Frontend/src/app/(dashboard)/dashboard/materials/` (yeni, duzenle/[id], liste, gruplar, paketler, toplu-aktarim, depolar)

**QA raporları:**
- `docs/qa/malzeme-test-analiz-2026-06-27.md`, `docs/qa/malzeme-birim-test-onerisi.md`, `docs/qa/edge-negatif-test-raporu.md`, `docs/qa/sistem-zayif-yonler.md`
