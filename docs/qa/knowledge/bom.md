# QA Bilgi Tabanı — Reçete (BOM)

> Kaynak: kod okuması (2026-06-29). Tüm iddialar dosya:satır referansıyla; emin olunmayanlar **DOĞRULANMALI** etiketli.

## 1. Genel Bakış

Reçete / Ürün Ağacı (BOM = Bill of Materials) modülü, bir **mamulün** hangi **bileşenlerden** ve ne miktarda üretildiğini tanımlar. Modül üç tablodan oluşur: başlık (`bom_headers`), satır (`bom_lines`) ve revizyon günlüğü (`bom_revision_log`).

BOM iki ana amaca hizmet eder:
1. **Üretim** — Üretim emri oluştururken bileşen listesini (BOM snapshot) sağlamak; doğrudan `produce` endpoint'i ile basit montaj/üretim stok hareketi (261 bileşen çıkışı + 131 mamul girişi) yapmak.
2. **Dinamik paket (bundle) satışı** — `bundle_type == "DYNAMIC"` malzemelerde paketin kendi stoğu tutulmadan, satışta bileşenlerin patlatılıp (`explode`) stoktan düşülmesi.

Servis ayrıca **çok seviyeli patlatma** (alt-reçeteleri özyinelemeli açma), **stok kontrolü** (`stock-check`), **ürün ağacı görselleştirme** (`tree`) ve **döngü engeli** yetenekleri sunar.

Kaynak: `app/services/bom_service.py`, `app/api/v1/bom.py`.

## 2. Veri Modeli

### 2.1 `bom_headers` (BomHeader) — `app/models/inventory/bom_header.py`

| Alan | Tip | Not |
|---|---|---|
| `id` | UUID (PK) | |
| `material_id` | UUID FK → `material_master.id` (`ondelete=CASCADE`) | **Mamul** malzeme. Malzeme silinirse BOM da silinir. index'li. |
| `bom_code` | String(40) | **Benzersiz** — `UniqueConstraint("bom_code", name="uq_bom_headers_code")` (tenant şeması içinde). Servis `.strip()` uygular. |
| `name` | String(200) | Zorunlu. |
| `description` | Text | Opsiyonel. |
| `revision_note` | Text | Revizyon notu; revizyon log'una kopyalanır. |
| `valid_from` / `valid_to` | Date | Geçerlilik tarihleri. **Hiçbir yerde iş kuralı olarak kontrol EDİLMİYOR** (sadece saklanıyor). |
| `version` | Integer (default 1) | Sürüm numarası. |
| `status` | String(20) (default `DRAFT`) | `DRAFT` / `ACTIVE` / `PASSIVE`. index'li. |
| `base_quantity` | Numeric(18,4) (default 1) | Reçetenin kaç birim mamul için tanımlandığı. Patlatma faktörü = `output_qty / base_quantity`. |
| `base_unit_id` | UUID FK → `units_of_measure.id` | Mamul baz birimi. |
| `is_active` | Boolean (default true) | `status` ile birlikte etkinlik kapısı. |
| `created_at/updated_at`, `created_by/updated_by` | denetim alanları | |

### 2.2 `bom_lines` (BomLine) — `app/models/inventory/bom_line.py`

| Alan | Tip | Not |
|---|---|---|
| `id` | UUID (PK) | |
| `bom_header_id` | UUID FK → `bom_headers.id` (`CASCADE`) | Başlık silinirse satır da silinir. |
| `line_number` | Integer | Satır sırası; servis aynı başlık içinde **tekilliğini** kontrol eder. |
| `component_material_id` | UUID FK → `material_master.id` (`ondelete=RESTRICT`) | **Bileşen** malzeme. Bileşen bir BOM'da kullanılıyorsa malzeme silinemez (RESTRICT). |
| `quantity` | Numeric(18,4) | Bileşen miktarı (`base_quantity` mamul için). Schema'da `gt=0` zorunlu. |
| `unit_of_measure_id` | UUID FK → `units_of_measure.id` | Bileşen birimi. |
| `scrap_rate` | Numeric(5,2) (default 0) | Fire **yüzdesi**. İhtiyaç = `qty * (1 + scrap_rate/100)`. Schema'da `0..100` aralığı. |
| `is_critical` | Boolean (default false) | Kritik bileşen bayrağı. |
| `note` | Text | |
| `unit_price_snapshot` | Numeric(18,4), nullable | "BOM oluşturma/güncellemede bileşen net birim fiyat snapshot" (model comment). **Servis bunu hesaplamıyor; girdiden olduğu gibi alıyor** (`bom_service.py:155`). DOĞRULANMALI: ön yüz bu değeri dolduruyor mu. |

### 2.3 `bom_revision_log` (BomRevisionLog) — `app/models/inventory/bom_revision_log.py`

| Alan | Tip | Not |
|---|---|---|
| `id` | UUID (PK) | |
| `bom_header_id` | UUID FK → `bom_headers.id` (`CASCADE`) | |
| `version` | Integer | O an başlığın `version` değeri kopyalanır. |
| `note` | Text | Revizyon notu. |
| `created_by` | UUID FK → `users.id` (`SET NULL`) | |
| `created_at` | timestamptz | |

> **Not:** Revizyon log'u **satırların / miktarların eski halini SAKLAMAZ**. Sadece `(version, note, kim, ne zaman)` tutar. Yani geçmiş bir reçete sürümünün bileşenleri geri getirilemez — log salt metinsel/sürüm geçmişidir.

### 2.4 Mamul–bileşen ilişkisi
- Mamul = `bom_headers.material_id`; bileşenler = `bom_lines.component_material_id`.
- İkisi de aynı `material_master` tablosuna işaret eder; yani bir malzeme hem mamul hem bileşen olabilir (çok seviyeli ağaç). Alt-reçete, bileşen malzemenin kendi aktif BOM'u ile kurulur (`get_active_for_material`).

### 2.5 Tenant scoping
Modeller `TenantBase`'den türer (`app/db/base.py`). Tenant izolasyonu **tenant_id kolonuyla değil, Postgres schema-per-tenant + `SET search_path`** ile sağlanır. Dolayısıyla `bom_code` benzersizliği tenant şeması içinde geçerlidir (global değil).

### 2.6 Aynı mamul için birden fazla aktif reçete olabilir mi?
**Hayır — tek aktif BOM modeli.** Veri tabanı kısıtı yok, ancak servis seviyesinde uygulanıyor:
- `activate()` çağrıldığında `deactivate_others_for_material(material_id, keep_id)` ile aynı mamulün diğer `ACTIVE` reçeteleri `PASSIVE` + `is_active=false` yapılır (`bom_service.py:274`, `bom_header_repository.py:48-60`).
- `get_active_for_material` zaten `version DESC` ile **tek satır** döndürür (`limit(1)`), yani çoklu aktif kaydolsa bile tüketici tek bir aktif görür.
- **Boşluk (DOĞRULANMALI):** `create()` doğrudan `status="ACTIVE"` ile çağrılırsa `deactivate_others` ÇALIŞMAZ (yalnız `activate` endpoint'i çağırır). Bu durumda aynı mamul için DB'de birden çok ACTIVE satır oluşabilir; tüketiciler `version DESC limit 1` ile en yüksek sürümü alır ama bu sessiz bir tutarsızlıktır.

## 3. İş Kuralları & Doğrulamalar

### 3.1 Durum yaşam döngüsü (status machine)

| Durum | Anlamı | Geçiş | Tetikleyen |
|---|---|---|---|
| `DRAFT` | Taslak (create default) | → ACTIVE | `POST /{id}/activate` |
| `ACTIVE` | Etkin, üretim/satış patlatması yapılabilir | → PASSIVE | `POST /{id}/deactivate` veya başka BOM aktive edilince |
| `PASSIVE` | Pasif | → ACTIVE | `POST /{id}/activate` |

- **activate** (`bom_service.py:263`): satırsız BOM etkinleştirilemez (400). `status=ACTIVE`, `is_active=true`, aynı mamulün diğer aktifleri pasifleştirilir.
- **deactivate** (`:279`): `status=PASSIVE`, `is_active=false`. (Açık üretim emri kontrolü YOK — emir snapshot kullandığından sorun değil; bkz. §5.)
- **produce / explode / dynamic bundle** yalnız `status=="ACTIVE" and is_active` ise çalışır; aksi halde 400 (`:442`, `:512`, `:600`).
- Status, schema `field_validator` ile yalnız `{DRAFT, ACTIVE, PASSIVE}` ve büyük harfe normalize edilir (`schemas/bom.py`).

### 3.2 Satır / miktar / birim doğrulaması (`_validate_lines`, `bom_service.py:103`)
- `line_number` aynı reçete içinde **tekrarlanamaz** (400 "Tekrarlanan satır numarası").
- Bileşen mamul ile **aynı olamaz** (`component_material_id == finished_id` → 400 "Bileşen mamul ile aynı olamaz").
- Bileşen malzemenin **varlığı** kontrol edilir (`get_by_id` yoksa 400 "Bileşen malzeme bulunamadı").
- Bileşen birimi (`unit_of_measure_id`) UoM tablosunda var mı kontrol edilir (`_validate_uom`).
- **Döngü engeli** (aşağı).
- Schema seviyesi: `line_number >= 1`, `quantity > 0`, `scrap_rate 0..100`, `base_quantity > 0` (`schemas/bom.py`).
- **KAPANDI (2026-07-18, kısmi):** `_validate_lines` artık bileşen satır birimini `assert_uom_for_material` ile bileşen malzemenin tanımlı birimlerinden (base/sales/purchase/stock) birine zorluyor (create+update). **UYARI (regresyon riski):** guard create+update'te tüm bileşen satırlarını doğrular → bileşen birimi 4 slot dışında olan **mevcut (legacy) BOM'lar re-save/PUT anında 400'e takılabilir**; ayrıca dönüşüm tablosu tüketilmediğinden 4 slot içi boyut-uyumsuz birim hâlâ mümkün (üretim 261 dönüşümsüz). Deploy öncesi: (a) legacy 4-slot-dışı birimli BOM var mı, (b) reçete editörü bileşen birimini malzemenin birimleriyle sınırlıyor mu — doğrulanmalı.
- **EKSİK:** Bileşen malzeme için `assert_material_usable` çağrılmıyor (sadece mamul için, create'te). Yani pasif/bloklu bir bileşen BOM satırına eklenebilir. DOĞRULANMALI: bu istenen davranış mı.

### 3.3 Döngüsel reçete (kendini içerme) engeli
**İki katmanlı, mevcut:**
1. **Yazma anında** (`_would_create_cycle` → `_component_reaches_material`, `bom_service.py:77-101`): yeni satır eklenirken, bileşenin (aktif BOM'u üzerinden) mamule geri ulaşıp ulaşmadığı özyinelemeli aranır. Ulaşırsa 400 "Ürün ağacında döngü oluşur; kayıt reddedildi". `visited` set'i ile sonsuz döngü korunur.
2. **Patlatma anında** (`_explode_leaf_needs`, `:408-415`): patlatma sırasında `visiting` frozenset'inde tekrar görülen malzeme → 400 "Ürün ağacında döngü tespit edildi". Bir güvenlik ağı.

> **DOĞRULANMALI sınır:** `_would_create_cycle` yalnız **aktif** alt-BOM'ları takip eder (`get_active_for_material`). Bileşenin DRAFT/PASSIVE bir alt-BOM'u döngü yaratacaksa, o BOM sonradan aktive edilirse döngü çalışma anında ancak patlatmada yakalanır.

### 3.4 Revizyon log'u nasıl yazılıyor
- **create** (`:159`): her zaman bir log yazılır; not = `revision_note or "İlk kayıt"`.
- **patch** (`:197, 249`): `log_keys = {lines, material_id, version, revision_note, valid_from, valid_to, name}` kümesinden herhangi biri değiştiyse log yazılır; not = `header.revision_note or "BOM güncellendi"`. Sadece `status`/`description`/`base_quantity`/`is_active` değişirse log YAZILMAZ.
- Log yazımı `version`'ı **otomatik artırmaz**; `version` ancak patch ile açıkça gönderilirse değişir. DOĞRULANMALI: ön yüz patch'te `version`'ı elle artırıyor mu.

### 3.5 patch'te satır güncelleme
`patch` içinde `lines` gönderilirse **tüm satırlar silinip yeniden yaratılır** (`delete_all_for_bom` + create döngüsü, `:231-244`). Yani satır id'leri kalıcı değildir; kısmi satır güncelleme yok (full-replace).

## 4. API Yüzeyi (`app/api/v1/bom.py`)

Tüm endpoint'ler `get_current_user` gerektirir. Prefix: `/api/v1/bom`.

| Metot | Yol | İşlev |
|---|---|---|
| GET | `` | Tüm BOM'lar (skip/limit, `created_at desc`). |
| GET | `/by-material/{material_id}` | Mamule göre BOM listesi (`version desc`). |
| GET | `/{bom_id}` | Tek BOM + satırları. |
| GET | `/{bom_id}/revisions` | Revizyon günlüğü. |
| GET | `/{bom_id}/stock-check?quantity=` | Verilen üretim miktarı için yaprak ihtiyaç vs. stok (`quantity > 0` zorunlu). |
| GET | `/{bom_id}/tree` | Çok seviyeli ürün ağacı (özyinelemeli). |
| POST | `` | Oluştur. |
| PATCH | `/{bom_id}` | Güncelle (satırlar full-replace). |
| POST | `/{bom_id}/activate` | Etkinleştir (diğer aktifleri pasifler). |
| POST | `/{bom_id}/deactivate` | Pasifleştir. |
| POST | `/{bom_id}/produce` | Üretim hareketi: 261 (bileşen çıkış) + 131 (mamul giriş). |
| POST | `/{bom_id}/explode` | Dinamik paket satışı: yalnız 261 (bileşen çıkış), mamule 131 YOK. |

- `produce` ve `explode` ortak gövde: `BomProduceRequest { quantity > 0 }`.
- `stock_check`/`tree`/`produce` yaprak seviyesine kadar patlatma yapar (alt-BOM'ları özyinelemeli açar). `build_tree` (`:291`) görsel ağaç, `_explode_leaf_needs` (`:408`) net ihtiyaç içindir.

## 5. Modüller-Arası Kontratlar

### GELEN
- **Malzeme (materials):** Hem mamul (`material_id`) hem bileşen (`component_material_id`) `material_master`'a bağlı.
  - create'te **mamul** için `assert_material_usable(mat, "production")` (pasif/bloklu/kullanımdan kaldırılmış engeli) — `bom_service.py:124`. Bileşenler için bu kapı **yok** (§3.2).
  - Stok/birim alanları malzemeden okunur: `stock_unit_of_measure_id or base_unit_of_measure_id`, `stock_management_enabled`, `allow_negative_stock`, `bundle_type`.
- **Birim (uom):** `base_unit_id` ve satır `unit_of_measure_id` `units_of_measure`'a bağlı; yalnızca varlık kontrolü (§3.2 birim çapraz-doğrulama eksiği).
- **Stok (stock):** `produce`/`explode`/`stock_check` `StockService` üzerinden `fetch_balance_entity` (on_hand − reserved) okur ve `apply_internal_movements` ile hareket basar.

### GİDEN
- **Üretim emri (production):** Üretim emri oluştururken **etkin BOM zorunlu**:
  - `get_active_for_material(...)` ile aktif BOM aranır; yoksa emir açılmaz (`production_service.py:175-178, 584-586, 851-853`).
  - **Bileşen patlatma nerede:** `production_service._build_components_for_bom` (`:417-451`) BOM'un **1. seviye satırlarını** üretim emri bileşenlerine kopyalar. Çok seviyeli patlatma emir **release** edilince `_expand_child_production_orders` / release-MRP ile özyinelemeli yapılır (`sistem-zayif-yonler.md:74`; `_MAX_PLAN_DEPTH=30` döngü koruması).
  - `bom_service.produce`/`explode`'daki **yaprak-seviye** patlatma (`leaf_requirements_for_output`) üretim emri akışından **ayrıdır**; doğrudan basit montaj/dinamik paket için kullanılır.
- **Snapshot mi, canlı mı?** **SNAPSHOT.** Üretim emri oluşurken `bom_header_id_snapshot` saklanır (`production_order.py:47`, FK `ondelete=RESTRICT`) ve bileşenler emir satırlarına kopyalanır. **Reçete sonradan değişse/pasifleşse açık emir ETKİLENMEZ** — emir kendi snapshot'ından çalışır (`sistem-zayif-yonler.md:76` "doğru ERP davranışı"). FK RESTRICT olduğu için bir emir tarafından referans verilen BOM başlığı silinemez.
  - Buna karşılık `bom_service.produce`/`explode` endpoint'leri **canlı** BOM'u okur (snapshot tutmaz); bunlar tek seferlik anlık işlemlerdir.
- **Satış (sales / dinamik paket):** `explode_bundle_for_sale` ve `compute_dynamic_bundle_leaf_needs` (`:497, 574`) yalnız `bundle_type=="DYNAMIC"` malzemeler için; satışta bileşenleri 261 ile düşer, paketin kendi stoğu (131) tutulmaz. `produce` ise DYNAMIC malzemeyi **reddeder** (`:456-460`).

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

| # | Bulgu | Önem | Kaynak |
|---|---|---|---|
| B-1 | **Birim üyelik doğrulaması — ÇÖZÜLDÜ (2026-07-18, kısmi):** `assert_uom_for_material` bileşen satırında çağrılıyor (bileşenin tanımlı 4 biriminden biri olmalı). Kalıntı: dönüşüm/boyut doğrulaması yok (üretim 261 dönüşümsüz); legacy BOM re-save regresyon riski (bkz. §3.2 UYARI). | ORTA→DÜŞÜK | `bom_service._validate_lines`; `qa-malzeme-uom-guard-regresyon-2026-07-18` |
| B-2 | **Bileşende pasif/blok kapısı yok:** `assert_material_usable` sadece mamule uygulanıyor; pasif/üretim-bloklu malzeme bileşen olarak eklenebilir. | DÜŞÜK-ORTA | `bom_service.py:111-124` (DOĞRULANMALI: kasıtlı mı) |
| B-3 | **`create(status=ACTIVE)` çoklu-aktif sızıntısı:** create yolu `deactivate_others` çağırmaz; doğrudan ACTIVE oluşturulursa aynı mamul için >1 ACTIVE kayıt kalabilir (tüketici `version desc limit 1` ile maskeler). | DÜŞÜK | `bom_service.py:118-168` vs `:274` |
| B-4 | **Revizyon log içerik snapshot'ı tutmuyor:** sadece version+not; eski satır/miktarlar geri alınamaz. Gerçek versiyonlama yok. | DÜŞÜK | `bom_revision_log.py`; `bom_service.py:249-259` |
| B-5 | **`valid_from`/`valid_to` hiçbir yerde uygulanmıyor:** geçerlilik dışı reçete ile üretim/patlatma engellenmez. | DÜŞÜK | `bom_header.py:29-30`; serviste kullanım yok |
| B-6 | **Döngü kontrolü yalnız aktif alt-BOM'ları izler:** DRAFT/PASSIVE alt-reçeteler üzerinden oluşacak döngü yazımda yakalanmaz (patlatmada yakalanır). | DÜŞÜK | `bom_service.py:92, 416` |
| B-7 | **MRP/çok seviyeli net ihtiyaç planlama** ihtiyaç planında yok (ÜR-4 — ertelendi); planlama BOM yaprak seviyesine inmiyor, ancak emir release'inde patlatma var. | ORTA (özellik) | `sistem-zayif-yonler.md:46-49, 124` |
| B-8 | **`produce`/`explode` eşzamanlılık kilidi (DOĞRULANMALI):** bu endpoint'lerde satır kilidi (`for_update`) görünmüyor; iki eşzamanlı çağrı aynı `available`'ı görüp stoğu aşabilir (üretim emri tarafında ÜR-2 kilidi eklendi, ama doğrudan `bom_service` yolu ayrı). | ORTA | analoji: `sistem-zayif-yonler.md:35-38` |

## 7. Test Girdileri & Edge Case'ler

**Oluşturma / doğrulama**
- Aynı `bom_code` (trim sonrası) ile ikinci kayıt → `DuplicateRecordError`.
- `material_id` olmayan malzeme → 404; pasif/bloklu mamul → 400 (assert_material_usable).
- Aynı `line_number` iki satırda → 400.
- Bileşen = mamul → 400.
- Bileşen olmayan malzeme / geçersiz UoM → 400.
- `quantity <= 0`, `scrap_rate > 100`, `base_quantity <= 0` → 422 (schema).
- Döngü: A→B, B→A reçete eklemeye çalış → 400 (B aktifse).

**Durum geçişi**
- Satırsız BOM activate → 400.
- DRAFT BOM ile produce/explode → 400 ("Yalnızca etkin...").
- activate sonrası aynı mamulün önceki aktifi PASSIVE mı? (deactivate_others doğrulaması).

**Patlatma / stok**
- `base_quantity` ile `output_quantity` farkı: faktör = `output/base`; örn base=10, output=25 → faktör 2.5.
- `scrap_rate=10` → ihtiyaç 1.1× kontrol.
- Çok seviyeli: mamul→yarımamul→hammadde, yaprak ihtiyaçların doğru toplanması (`_explode_leaf_needs` accumulator).
- `stock_management_enabled=false` bileşen → stock_check `sufficient=True` ve produce'da atlanır.
- `allow_negative_stock=true` → yetersiz stokta bile produce geçer; false ve yetersiz → 409.
- Aktif alt-BOM olmayan bileşen → yaprak kabul edilir (kendi ihtiyacı döner).

**Snapshot davranışı**
- Üretim emri açıldıktan sonra BOM satırını değiştir → açık emir bileşenleri DEĞİŞMEMELİ.
- BOM'u pasifleştir → açık emir confirm hâlâ çalışmalı (snapshot).
- Snapshot'lanmış BOM'u silmeye çalış → FK RESTRICT engeller.

**Dinamik paket**
- DYNAMIC malzeme produce → 400; explode → yalnız 261 hareketleri, 131 YOK.
- Non-DYNAMIC malzeme explode → 400.

**Edge**
- `version` artmadan çoklu patch → revizyon log'ları aynı version ile birikir.
- `produce(quantity)` çok büyük → Numeric(18,4) taşması (DOĞRULANMALI: 500 mü, validasyon mu).

## 8. Kaynak Dosyalar

**Backend**
- `ERP-Backend/backend/app/models/inventory/bom_header.py`
- `ERP-Backend/backend/app/models/inventory/bom_line.py`
- `ERP-Backend/backend/app/models/inventory/bom_revision_log.py`
- `ERP-Backend/backend/app/services/bom_service.py`
- `ERP-Backend/backend/app/api/v1/bom.py`
- `ERP-Backend/backend/app/schemas/bom.py`
- `ERP-Backend/backend/app/repositories/bom_header_repository.py`
- `ERP-Backend/backend/app/repositories/bom_line_repository.py`
- `ERP-Backend/backend/app/repositories/bom_revision_log_repository.py`
- `ERP-Backend/backend/app/services/material_usage_guard.py`
- `ERP-Backend/backend/app/services/production_service.py` (BOM tüketimi / snapshot)
- `ERP-Backend/backend/app/models/production/production_order.py` (`bom_header_id_snapshot`)

**Frontend**
- `ERP-Frontend/src/features/bom/components/BomCreateScreen.tsx`
- `ERP-Frontend/src/features/bom/components/BomEditorScreen.tsx` (ağaç/üretim/geçmiş sekmeleri)
- `ERP-Frontend/src/features/bom/components/BomMaterialPickerModal.tsx`
- `ERP-Frontend/src/features/bom/services/bomApi.ts`
- `ERP-Frontend/src/features/bom/bomHeaderMaterialFilter.ts`
- `ERP-Frontend/src/app/(dashboard)/dashboard/bom/` (liste / yeni / duzenle)

**QA**
- `docs/qa/sistem-zayif-yonler.md` (ÜR-1..7, BOM snapshot/MRP)
- `docs/qa/surec-entegrasyon-test-raporu.md` (X-5 birim çapraz-doğrulama)
