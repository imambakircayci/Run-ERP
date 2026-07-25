# QA Bilgi Tabanı — Satınalma (Procurement)

> Kaynak: yalnızca koddan doğrulanmıştır. Emin olunmayan davranışlar **DOĞRULANMALI** olarak işaretlidir.
> Sistem çok kiracılıdır (multi-tenant): tüm satınalma tabloları `TenantBase`'ten türer; schema belirtmez, çalışma anında `SET search_path` ile tenant şemasına yönlendirilir (`app/db/base.py`). Belge numarası serileri (SAT-/SAS-/MAK-/SAF-) **tenant şeması içinde** üretildiğinden tenant başına ayrıdır.

## 1. Genel Bakış (talep → sipariş → mal kabul zinciri)

Satınalma modülü üç ana belge tipi üzerinde çalışan bir zincirdir:

1. **Satınalma Talebi (SAT)** — `PurchaseRequisitionHeader/Line`. İhtiyaç bildirimi. Statü: `draft → submitted → approved`. Belge no: `SAT-YYYY-NNNNNN`.
2. **Satınalma Siparişi (SAS)** — `PurchaseOrderHeader/Line`. Tedarikçiye verilen sipariş. Statü: `open → partial → closed` (+ `cancelled`). Belge no: `SAS-YYYY-NNNNNN`.
3. **Mal Kabul (MAK / SAF)** — `PurchaseReceiptHeader/Line`. Fiziksel mal girişi (stok 101) ve değerleme kaynağı. Statü: `draft → posted`. Belge no: `MAK-YYYY-NNNNNN`; tedarikçi faturası kaydından sonra sistem fatura no `SAF-YYYY-NNNNNN` atanır.

Zincir esnektir:
- Talep **opsiyoneldir**: sipariş talebe bağlanmadan da açılabilir; mal kabul siparişe bağlanmadan da yapılabilir (siparişsiz/talepsiz giriş).
- Talep ve sipariş, **üretim emri serbest bırakma** ve **satış ihtiyaç planı (MRP)** tarafından da otomatik üretilir (bkz. Bölüm 5).
- Mal kabul post edildiğinde stok **anında** güncellenir; tedarikçi faturası ise ayrı bir adımda (register) cari/borç fişini oluşturur.

Ayrıca **satınalma iade** akışı vardır: post edilmiş ve faturalanmış bir SAF'a karşı `RETURN_INV` türünde iade belgesi (SAFI) + 122 stok çıkışı + ters yönlü cari fişi.

## 2. Veri Modeli

### Başlık + Satır yapısı

| Belge | Header tablosu | Line tablosu | Header→Line ilişki |
|---|---|---|---|
| Talep | `purchase_requisition_headers` | `purchase_requisition_lines` | cascade all, delete-orphan |
| Sipariş | `purchase_order_headers` | `purchase_order_lines` | cascade all, delete-orphan |
| Mal kabul | `purchase_receipt_headers` | `purchase_receipt_lines` | cascade all, delete-orphan |

Her satırda `UniqueConstraint(header_id, line_no)` vardır.

### Belgeler arası bağ alanları

- **SAS → SAT (sipariş, talebe):**
  - Başlık: `PurchaseOrderHeader.purchase_requisition_id → purchase_requisition_headers.id` (`ondelete=SET NULL`).
  - Satır: `PurchaseOrderLine.purchase_requisition_line_id → purchase_requisition_lines.id` (`SET NULL`).
- **MAK → SAS (mal kabul, siparişe):**
  - Satır: `PurchaseReceiptLine.purchase_order_line_id → purchase_order_lines.id` (`SET NULL`). Başlık seviyesinde MAK→SAS bağı yoktur; bağ **satır** düzeyindedir. Bir MAK belgesi birden çok SAS satırına ait satır içerebilir (aynı tedarikçi/para birimi/şube şartıyla).
- **SAT satır → Satış/üretim kaynağı:** `PurchaseRequisitionLine.sales_order_header_id`, `sales_order_line_id` (`SET NULL`), `supplier_partner_id` (önerilen tedarikçi).
- **Mal kabul → Stok:** `PurchaseReceiptLine.stock_movement_id → stock_movements.id` (`SET NULL`). Post anında doldurulur.
- **İade → kaynak SAF:** `PurchaseReceiptHeader.source_purchase_receipt_id` (başlık), `PurchaseReceiptLine.source_purchase_receipt_line_id` (satır, cap hesabı için).
- **Tedarikçi faturası gruplama (çoklu MAK tek fatura):** `supplier_purchase_invoice_group_id` + `supplier_purchase_invoice_primary_receipt_id`.

### Partner (cari) alanlarının rol farkı — ÖNEMLİ
- `PurchaseRequisitionHeader.partner_id` = **talep personeli** (talep eden kişi; `is_personnel` rolü zorunlu). Tedarikçi DEĞİLDİR.
- `PurchaseRequisitionLine.supplier_partner_id` = satır bazında **önerilen tedarikçi**.
- `PurchaseOrderHeader.partner_id` = **tedarikçi** (`is_supplier` zorunlu, `ondelete=RESTRICT`).
- `PurchaseReceiptHeader.partner_id` = **tedarikçi** (siparişsiz mal kabulde boş olabilir; `SET NULL`).

### Tenant scoping
Tüm tablolar `TenantBase` → tenant şemasına yönlendirilir. Branch (`branch_id`), warehouse (`warehouse_id`), material (`material_id`), uom (`unit_of_measure_id`) FK'ları aynı tenant şemasındaki tablolara bağlıdır. Cross-tenant veri sızıntısı schema-izolasyonu ile engellenir (kodda ayrı bir `tenant_id` kolon filtresi yoktur; izolasyon search_path düzeyindedir).

### Belge numarası üretimi
- `app/core/procurement_document_number.py`: format `PREFIX-YYYY-SSSSSS` (6 hane, sıfır dolgulu). Yıl, ilgili belgenin tarihinden (`request_date` / `order_date` / `receipt_date`) alınır.
- Numara, aynı yıl + aynı prefiks serisinde mevcut **maksimum sonek + 1** ile atanır (`max_numeric_suffix`). **Bu işlem `SELECT max` + `+1` mantığıyla çalışır; transaction izolasyonu / kilitleme yoktur → yüksek eşzamanlılıkta çakışma/duplikasyon riski DOĞRULANMALI (UniqueConstraint document_no üzerinde yoktur; `index=True` ama unique değil).**
- MAK için `MIA` (eski ayrı iade), SAF/SAFI fatura numaraları ayrı seridir. SAF/SAFI yalnızca tedarikçi fatura no kaydından sonra atanır (post anında değil).
- Numaralar tembel atanır: liste/GET sırasında boş `document_no` görülürse `ensure_*_document_number` ile doldurulur.

## 3. İş Kuralları & Doğrulamalar

### 3.1 Durum makineleri

**Satınalma Talebi (SAT)** — `purchase_requisition_service.py`
| Geçiş | Kaynak statü | Hedef statü | Tetikleyici / kural |
|---|---|---|---|
| Oluştur | — | `draft` | `create_draft` |
| Düzenle | `draft`, `submitted` | (aynı) | `update_draft`; başka statüde 409 |
| Onaya ilet / hazırla | `draft` | `approved` | `submit` — **doğrudan approved yapar (ayrı onay adımı atlanır)** |
| Onayla | `submitted` | `approved` | `approve` (eski/çok-aşamalı akış) |
| Sil | `draft`, `submitted` | silinir | her zaman |
| Sil | `approved` | silinir | yalnızca bağlı SAS/SAS-satırı yoksa, aksi halde 409 |

> NOT: `submit` çağrısı `draft → approved` (submitted'i atlar). `submitted` statüsü ancak eski akış / dış üretici kayıtlarında oluşur; `submit` `submitted`'i de `approved` yapar. Tek-kullanıcılı ortamda ayrı onay adımı görünmez (G-3 / W-4).

**Satınalma Siparişi (SAS)** — `compute_status_from_lines`
| Statü | Koşul |
|---|---|
| `open` | hiçbir satırda teslim yok (tüm `received_quantity == 0`) |
| `partial` | en az bir satırda teslim var ama hepsi tamamlanmamış |
| `closed` | tüm satırlarda `received_quantity >= ordered_quantity` |
| `cancelled` | ayrı tutulur; sync sırasında değiştirilmez |

Sipariş statüsü manuel değil; **mal kabul post/silme sonrası** `sync_header_status_from_lines` ile satır teslim miktarlarından türetilir.
- **Silme (`delete_open`):** yalnızca `open` + tüm satır `received==0` + post edilmiş mal kabul bağı yok + tedarikçi alış faturası yok. Aksi halde 409. (Taslak mal kabul bağı varken silmeye izin verilir; FK'lar SET NULL olur.)

**Mal Kabul (MAK)** — `purchase_receipt_service.py`
| Geçiş | Kaynak | Hedef | Kural |
|---|---|---|---|
| Taslak oluştur | — | `draft` | `create_draft` |
| Post (stok bas) | `draft` | `posted` | `post`; 101 hareketi + MAP güncelle |
| Direkt post | — | `posted` | `create_and_post` (tek istek) |
| Taslak sil | `draft` | silinir | `delete_draft` |
| Post sil | `posted` | silinir | `delete_posted`; 102 storno + SAS geri al; tedarikçi faturası/iade varsa 409 |

İade belgeleri (`kind=RETURN_INV`) `create_and_post_return` ile **tek atışta** `draft→posted` olur; ayrı taslak/post adımı yoktur.

### 3.2 Kısmi mal kabul / miktar denetimi

- **Kısmi mal kabul:** desteklenir. Bir SAS satırına birden çok MAK ile parça parça teslim yapılabilir; `received_quantity` birikir.
- **Sipariş miktarını aşan teslim (over-delivery):** **İZİN VERİLİR.** `post` içinde "Teslim fazlasına izin verilir; received_quantity sipariş miktarını aşabilir" yorumu açıktır; üst sınır kontrolü yoktur. Başlık `received >= ordered` ile `closed` olur.
- **Sipariş > talep:** Talep ile sipariş satır miktarı arasında üst-sınır karşılaştırması **yapılmaz**. Sipariş satırı bir talep satırına bağlandığında yalnızca **malzeme ve birim eşitliği** doğrulanır (`pr_line.material_id == line.material_id`, `unit_of_measure_id` eşitliği), miktar değil. Yani sipariş talepten fazla miktarda açılabilir.
- **İade miktarı:** kaynak SAF satırının `faturalanan miktar − önceden iade edilen` kalan tavanını aşamaz (`cumulative_returned_qty_by_source_line` + `eps=0.0001`); aşarsa 409.

### 3.3 Onay akışı, iptal kuralları

- **Onay:** Talepte `submit` doğrudan `approved` yapar (tek aşamalı). Sipariş için ayrı onay yoktur (oluşturulur oluşturulmaz `open`). Mal kabul "post" eylemi onay yerine geçer.
- **SAS'a yalnızca onaylı talep bağlanır:** Sipariş oluştururken bağlanan talebin (veya talep satırının başlığının) statüsü `approved` değilse 400.
- **İptal yerine silme:** Sistem genelde "iptal statüsü" yerine **silme** kullanır (SAS'ta `cancelled` statüsü modelde var ama `delete_open` silme akışı tercih edilir). Mal kabul iptali = `delete_posted` (102 storno).

### 3.4 Fiyat / tutar / KDV hesaplaması

- **Talep satırı `unit_price`:** opsiyonel. Boş gelirse (üretim/MRP otomatik talepleri) malzeme ana verisinin `purchase_price`'ından devralınır.
- **Mal kabul satırı:** `quantity`, `unit_price` (negatif olamaz), `line_amount` (verilmezse `quantity*unit_price`), `vat_rate_percent`, `additional_tax_rate_percent` (ÖTV).
- **Brüt (KDV+ÖTV dahil):** `line_amount + line_amount*KDV% + line_amount*ÖTV%`, satır bazında toplanır, `0.01`'e yuvarlanır (`_receipt_gross_for_supplier_voucher`). Frontend `makTaxTotals.gross` ile birebir aynı.
- **MAP (hareketli ağırlıklı ortalama maliyet):** Post anında, **net birim fiyat** (KDV hariç) üzerinden hesaplanır:
  - `new_avg = (old_qty*old_avg + qty*unit_price) / new_qty` (stok > 0 ise); stok ≤ 0 ise `new_avg = unit_price`.
  - Malzeme `average_purchase_unit_price`, `last_purchase_unit_price`, `last_purchase_at`, `purchase_price` güncellenir.
  - Mal kabul silme/iade sonrası MAP, fiyat geçmişinden **kronolojik olarak yeniden hesaplanır** (`_refresh_material_purchase_aggregates`).
- **Tedarikçi fatura snapshot'ı:** Fatura kaydında satır bazında `supplier_invoice_unit_price/line_amount/vat/otv` ayrı saklanır; MAK fiyatı stok/MAP kaynağı olarak kalır, SAF ekranları snapshot'ı gösterir. Fatura satır fiyatı MAK'tan farklı olabilir (MAP'i değiştirmez).
- **Döviz:** TRY dışı para biriminde fatura için kur (`fx_rate`) body'de verilir; yoksa TCMB kuru (fatura tarihi, 7 gün geriye fallback) çekilir; bulunamazsa 400.

## 4. API Yüzeyi (METHOD path → amaç)

Prefiksler router'da tanımlı (genelde `/api/v1`). Tüm uçlar tenant bağlamında çalışır.

**Talep — `purchase_requisitions.py`**
| Method | Path | Amaç |
|---|---|---|
| GET | `/purchase-requisitions` | Listele (filtre: status, search, tarih, `eligible_for_po`, `partner_id`, `has_linked_purchase_order`) |
| GET | `/purchase-requisitions/{req_id}` | Tek talep |
| POST | `/purchase-requisitions` | Taslak oluştur |
| PUT | `/purchase-requisitions/{req_id}` | Güncelle (draft/submitted) |
| DELETE | `/purchase-requisitions/{req_id}` | Sil |
| POST | `/purchase-requisitions/{req_id}/submit` | Onaya ilet (→ approved) |
| POST | `/purchase-requisitions/{req_id}/approve` | Onayla |

**Sipariş — `purchase_orders.py`**
| Method | Path | Amaç |
|---|---|---|
| GET | `/purchase-orders` | Listele (filtre: `purchase_requisition_id`) |
| GET | `/purchase-orders/lookup/by-line/{line_id}` | Satır id'den başlık |
| GET | `/purchase-orders/{order_id}` | Tek sipariş |
| POST | `/purchase-orders` | Oluştur |
| DELETE | `/purchase-orders/{order_id}` | Sil (yalnızca açık/teslimsiz) |

**Mal kabul / fatura / iade — `purchase_receipts.py`**
| Method | Path | Amaç |
|---|---|---|
| GET | `/purchase-receipts` | Listele (filtre: partner, status, fatura var/yok, kind, kaynak SAF) |
| GET | `/purchase-receipts/{receipt_id}` | Tek belge |
| POST | `/purchase-receipts` | Taslak mal kabul |
| POST | `/purchase-receipts/direct-post` | Oluştur + post (tek istek) |
| POST | `/purchase-receipts/{receipt_id}/post` | Taslağı post et (stok bas) |
| POST | `/purchase-receipts/.../register-supplier-invoice` | Tedarikçi faturası + cari fişi kaydet |
| DELETE | `/purchase-receipts/.../supplier-invoice` | Tedarikçi faturasını kaldır |
| DELETE | `/purchase-receipts/{receipt_id}` | Mal kabul sil (draft veya posted) |
| GET | `/purchase-receipts/returnable/{source_receipt_id}` | İade için kaynak SAF + kalan tavan |
| POST | `/purchase-receipts/returns` | İade oluştur+post (SAFI + 122 + cari) |
| DELETE | `/purchase-receipts/returns/{return_receipt_id}` | İade sil |

**Workspace / display**
| Method | Path | Amaç |
|---|---|---|
| GET | `/procurement-workspace/summary` | KPI özeti (talep durum sayıları, açık sipariş, post mal kabul) |
| — | `procurement_creator_display.py` | Oluşturan kullanıcı id→görünen ad eşlemesi (yardımcı) |

## 5. Modüller-Arası Kontratlar (EN ÖNEMLİ BÖLÜM)

### 5.1 GİDEN: Mal kabul → STOK

- **Servis:** `StockService.post_goods_receipt_movement` (yalnızca `PurchaseReceiptService.post` çağırır).
- **Zaman:** MAK belgesi `draft → posted` olduğunda (post anında, senkron, aynı transaction).
- **Hareket tipi:** **101** (mal giriş). Satır deposuna (`warehouse_id`) yazılır; çoklu depo kapalı olsa bile MAK satırında seçilen depo hedeftir.
- **Geri alma:** mal kabul silme → **102** storno (`reverse_goods_receipt_101`). Aynı 101 için 102 zaten varsa 409.
- **Ön koşul:** Malzemenin `stock_management_enabled = true` olması ve satır biriminin stok bakiyesi birimiyle aynı olması gerekir; aksi halde post reddedilir. `bundle_type == DYNAMIC` malzemesine mal kabul satırı eklenemez.

### 5.2 GİDEN: Mal kabul → FİNANS (cari / borç / fatura)

- **Stok girişi finansı TETİKLEMEZ.** 101 post anında otomatik cari/borç fişi oluşmaz. (Eski davranışta MAK post'unda SAF atanabiliyordu; artık `_reconcile_saf_with_supplier_invoice` ile tedarikçi faturası yoksa SAF geri alınır.)
- **Cari/borç fişi ancak `register_supplier_purchase_invoice` ile oluşur:**
  - `VoucherEntryService.create_posted` ile `voucher_type=SUPPLIER_PURCHASE_INVOICE` (seri `PI`) cari fişi yazılır. Satış faturasındaki `PARTNER_DEBIT` ile simetrik (tedarikçi alacaklanır).
  - Brüt tutar (KDV+ÖTV dahil), matrah, efektif KDV/ÖTV oranları hesaplanır; döviz kuru çözülür; vade tarihi (`due_date` veya `payment_term_days`'ten) belirlenir.
  - Birden çok MAK tek faturaya birleşebilir (aynı tedarikçi + para birimi + tek şube). Şube bazında ayrı voucher grupları açılır.
  - Idempotent marker: `AUTO_SUPPLIER_PURCHASE_INVOICE:{receipt_id}`; tekrar kaydı 409 (multi) veya no-op (tek).
- **İade → finans:** `create_and_post_return` ters yönlü `SUPPLIER_PURCHASE_RETURN_INVOICE` (seri `PRI`) fişi basar (tedarikçi alacağını azaltır) + 122 stok çıkışı.
- **Fatura silme:** `delete_supplier_purchase_invoice` voucher'ı önce iptal (`cancel`) sonra siler (`delete_voucher`), MAK üzerindeki fatura alanlarını temizler.

### 5.3 GELEN: Tedarikçi = partner (cari rol kontrolü)

- **Paylaşılan kapı:** `assert_partner_usable(partner, "purchase")` (`partner_usage_guard.py`). Kontroller:
  - `status == ACTIVE` değilse → 400 (pasif cari).
  - `is_supplier` değilse → 400 (tedarikçi rolü yok).
  - `supplier_json.purchasing_blocked` true ise → 400 (satınalma bloğu).
- **Nerede çağrılır:**
  - **SAS oluşturma** (`purchase_order_service.create`): partner `assert_partner_usable(..., "purchase")` ✅
  - **Mal kabul taslak** (`create_draft`): partner verilmişse ✅
  - **Tedarikçi faturası kaydı:** ayrıca `partner.is_supplier` doğrudan kontrol edilir ✅
  - **Talep (SAT):** partner = **personel** olduğundan tedarikçi kontrolü uygulanmaz; `is_personnel` kontrolü vardır. SAT satırındaki `supplier_partner_id` için **tedarikçi rol/blok doğrulaması YOKTUR (DOĞRULANMALI: önerilen tedarikçinin geçerliliği talepte denetlenmez).**

### 5.4 GELEN: Malzeme aktiflik / blok / birim

- **`assert_material_usable(mat, "purchase")`** (`material_usage_guard.py`) talep, sipariş ve mal kabul taslağında çağrılır:
  - `is_active=false`, `discontinuation_date <= bugün`, veya `purchase_blocked=true` → 400.
- **Şube uyumu:** Malzemenin ilgili şubede tanımlı olması (`is_material_in_branch`) talep/sipariş/mal kabulde doğrulanır.
- **Birim çapraz-doğrulama — KAPANDI (2026-07-18):** `assert_uom_for_material` artık satınalma talebi (create+update), satınalma siparişi ve mal kabulde (yalnız **PO'ya bağlı olmayan** standalone satır — PO'lu satırda birim uyumu PO-satır eşitliğiyle garanti) çağrılıyor. Boyut-uyumsuz/tanımsız birim (ör. KG malzemeyi LT ile) satınalma belgelerine artık girmez (400). Kalıntı: birim dönüşüm tablosu hâlâ tüketilmiyor (materials.md §6.1), yani 4 tanımlı birim kendi arasında boyut-uyumsuz olabilir.

### 5.5 Üretim / satış → satınalma talebi üretimi

İki yer otomatik **SAT** üretir (ikisi de `create_draft` + `submit` → `approved`):

1. **Üretim emri serbest bırakma** (`production_service.py` ~1324-1370): BOM bileşen ihtiyaçları malzeme bazında birleştirilir, eksik bileşenler için talep satırları oluşturulur (`sales_order_header_id/line_id`, `supplier_partner_id` taşınır).
2. **Satış ihtiyaç planı / MRP** (`sales_requirement_plan_service.py` ~458-504): `PLAN_BUCKET_PURCHASE` satırları malzeme bazında toplanır, `sales_order_header_id/line_id` ile bağlı SAT üretilir.

Bu otomatik taleplerde `unit_price` boş gelir → malzeme `purchase_price`'ından devralınır.

## 6. Bilinen Zayıf Noktalar / Açık Bulgular (kaynak ver)

1. **G-3 / W-4 — Onay akışı tek aşamalı:** Talepte `submit` doğrudan `approved` yapar; ayrı onay adımı yok. Çok kullanıcılı onay zinciri kurulmuş gibi görünmez. Kaynak: `docs/qa/sistem-zayif-yonler.md` (G-3), `docs/qa/ofu-tekstil-uctan-uca-analiz.md` (W-4); kod: `purchase_requisition_service.submit`.
2. **X-3 — `purchasing_blocked` (eski bulgu, DÜZELTİLDİ):** Süreç-entegrasyon raporunda satınalmaya kapalı tedarikçiden mal kabul engellenmiyordu. **Kod artık `assert_partner_usable(..., "purchase")` ile blok + rol + aktiflik doğruluyor** (`purchase_order_service.py`, `purchase_receipt_service.py`). Kaynak: `docs/qa/surec-entegrasyon-test-raporu.md` X-3/GM-2.
3. **X-5 — Birim çapraz-doğrulama satınalmada — ÇÖZÜLDÜ (2026-07-18):** `assert_uom_for_material` artık PR/PO/mal kabul (standalone satır) satır-kabulünde çağrılıyor; boyut-uyumsuz/tanımsız birim 400 döner. Kalıntı: dönüşüm tablosu tüketilmiyor. Kaynak: `qa-malzeme-uom-guard-regresyon-2026-07-18`.
4. **Orphan satınalma talebi (AÇIK):** Satış siparişi iptal/değişiminde yalnız `PLANNED & teyitsiz` üretim emri iptal ediliyor; RELEASED emirlerin türettiği SAT'lar temizlenmiyor → orphan/gereksiz talep. Kaynak: `docs/qa/sistem-zayif-yonler.md` (`sales_order_service.py:1207-1217`).
5. **Eşzamanlılık — çift talep:** İki eşzamanlı üretim `release` ikisi de `PLANNED` görüp çift alt-emir + **çift satınalma talebi** üretebilir (release'de kilit/idempotency zayıf). Kaynak: `docs/qa/sistem-zayif-yonler.md`.
6. **Belge no üretiminde kilit yok (DOĞRULANMALI risk):** `SELECT max(sonek)+1` deseni; `document_no` üzerinde unique constraint yok → yüksek eşzamanlılıkta numara çakışması/duplikasyon mümkün. Kod: `purchase_*_service.ensure_*_document_number` + `procurement_document_number.py`.
7. **Over-delivery serbest:** Mal kabul sipariş miktarını aşabilir; üst sınır kontrolü yok (tasarım gereği). İstenmeyen fazla teslim sessizce kabul edilir.

## 7. Test Girdileri & Edge Case'ler

- **Talep:**
  - Satırsız talep → 400 ("En az bir talep satırı").
  - `partner_id` personel değilse → 400; pasif şube/depo → 400; malzeme şubede tanımlı değilse → 400; miktar ≤ 0 → 400.
  - `approved` talebi sil → bağlı SAS varsa 409, yoksa siler.
  - `submit` çağrısı sonrası statünün **doğrudan `approved`** olması (submitted atlanır) — test edilmeli.
- **Sipariş:**
  - 3 harfli olmayan/alfa olmayan para birimi → 400.
  - Onaylanmamış talebe bağlama → 400.
  - Sipariş satırı malzeme/birim, bağlı talep satırıyla uyuşmazsa → 400.
  - Teslim deposu sipariş şubesine ait değilse → 400.
  - `partial`/`closed` siparişi sil → 409.
- **Mal kabul:**
  - `stock_management_enabled=false` malzeme post → 400.
  - DYNAMIC bundle malzeme satırı → 400.
  - Aynı belge iki kez post → 409 ("zaten post edilmiş").
  - Çoklu SAS satırı tek MAK'ta farklı tedarikçi/para birimi/şube → 400.
  - Over-delivery (sipariş > teslim) → izin verilir, başlık `closed` olur — **regresyon testi adayı**.
  - Pasif depoya mal kabul → 400.
- **Tedarikçi faturası:**
  - Post edilmemiş MAK için fatura → 400.
  - Tedarikçi rolü olmayan cari → 400.
  - Brüt ≤ 0 → 400.
  - Çoklu MAK birleştirme: farklı tedarikçi/para birimi/şube → 400/409.
  - Aynı grup için ikinci fatura → 409 (idempotent).
- **İade:**
  - Faturalanmamış SAF'tan iade → 400.
  - İade miktarı kalan tavanı aşar → 409.
  - Aynı kaynak SAF + aynı iade fatura no tekrar → 409.
  - İade sil → 122 hareketleri 123 ile geri alınır, MAP yeniden hesaplanır.
- **Birim boşluğu (X-5) — düzeltildi:** Malzemenin tanımlı birimlerinden olmayan bir UoM ile satınalma talebi/siparişi/**standalone** mal kabulü dene → **400** (`assert_uom_for_material`). PO'ya bağlı mal kabulde birim uyumu PO-satır eşitlik kontrolüyle tutulur.
- **Çok kiracılı:** Tenant A'da oluşturulan SAT/SAS/MAK Tenant B'de görünmemeli; belge numaraları tenant başına bağımsız seri.
- **MAP doğrulaması:** Ardışık farklı fiyatlı mal kabuller sonrası `average_purchase_unit_price` ağırlıklı ortalamayı yansıtmalı; mal kabul/iade silme sonrası kronolojik yeniden hesap doğru olmalı.

## 8. Kaynak Dosyalar

**Modeller**
- `ERP-Backend/backend/app/models/procurement/purchase_requisition_header.py`
- `ERP-Backend/backend/app/models/procurement/purchase_requisition_line.py`
- `ERP-Backend/backend/app/models/procurement/purchase_order_header.py`
- `ERP-Backend/backend/app/models/procurement/purchase_order_line.py`
- `ERP-Backend/backend/app/models/procurement/purchase_receipt_header.py`
- `ERP-Backend/backend/app/models/procurement/purchase_receipt_line.py`

**Servisler**
- `ERP-Backend/backend/app/services/purchase_requisition_service.py`
- `ERP-Backend/backend/app/services/purchase_order_service.py`
- `ERP-Backend/backend/app/services/purchase_receipt_service.py`
- `ERP-Backend/backend/app/services/procurement_workspace_service.py`
- `ERP-Backend/backend/app/services/partner_usage_guard.py`
- `ERP-Backend/backend/app/services/material_usage_guard.py`
- `ERP-Backend/backend/app/services/stock_service.py` (101/102/122/123 hareketleri)

**Çekirdek / yardımcı**
- `ERP-Backend/backend/app/core/procurement_constants.py`
- `ERP-Backend/backend/app/core/procurement_document_number.py`

**API**
- `ERP-Backend/backend/app/api/v1/purchase_requisitions.py`
- `ERP-Backend/backend/app/api/v1/purchase_orders.py`
- `ERP-Backend/backend/app/api/v1/purchase_receipts.py`
- `ERP-Backend/backend/app/api/v1/procurement_workspace.py`
- `ERP-Backend/backend/app/api/v1/procurement_creator_display.py`

**Cross-module üreticiler**
- `ERP-Backend/backend/app/services/production_service.py` (release → SAT)
- `ERP-Backend/backend/app/services/sales_requirement_plan_service.py` (MRP → SAT)

**Frontend**
- `ERP-Frontend/src/features/procurement/` (MalKabulScreen, PurchaseOrderScreen, PurchaseRequisitionEditor, ProcurementInvoiceEntryScreen, ProcurementReturnInvoiceScreen, listeler vb.)
- `ERP-Frontend/src/app/(dashboard)/dashboard/procurement/` (talep, siparis, mal-kabul, fatura, fatura/iade, listeler, raporlar)

**QA referansları**
- `docs/qa/surec-entegrasyon-test-raporu.md` (X-3 partner blok, X-5 birim)
- `docs/qa/sistem-zayif-yonler.md` (G-3 onay, eşzamanlılık, orphan PR)
- `docs/qa/ofu-tekstil-uctan-uca-analiz.md` (W-4 onay; uçtan uca zincir doğrulaması)
