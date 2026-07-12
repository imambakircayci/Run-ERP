# QA Bilgi Tabanı — Stok (Stock)

> Kaynak: kod okuması (2026-06). Yalnız koddan doğrulanan davranışlar yazılmıştır; emin olunamayan yerlere **DOĞRULANMALI** notu eklenmiştir.

## 1. Genel Bakış

Stok modülü iki çekirdek tablo üzerine kuruludur:

- **`stock_balances`** — malzeme + depo bazlı *anlık durum* (eldeki ve rezerve miktar).
- **`stock_movements`** — her stok değişiminin *defter kaydı* (SAP MM tarzı 3 haneli hareket türü koduyla).

Bakiye asla doğrudan yazılmaz; her değişim önce bir hareket olarak basılır, ardından aynı işlem içinde bakiye güncellenir (`StockService._post_movement_internal`).

**Multi-tenant scoping:** Tüm stok/depo tabloları `TenantBase`'ten türer (`app/db/base.py`). İzolasyon şema (schema) bazlıdır: istek başına `get_tenant_session` `X-Tenant-ID` header'ını doğrulayıp `SET search_path TO "<schema>", public` çalıştırır (`app/api/deps.py:79-110`). Yani tablolarda `tenant_id` kolonu **yoktur**; ayrım PostgreSQL şeması ile sağlanır. `StockService` ayrıca `tenant_id` alır ama bunu yalnız `Tenant` kaydından `stock_multi_warehouse_enabled` bayrağını okumak için kullanır (`stock_service.py:49-54`).

**Çoklu depo modu:** Tenant düzeyinde `stock_multi_warehouse_enabled` bayrağı (public şemadaki `tenants` tablosu) ile açılır/kapanır. Kapalıyken tüm işlemler tek bir **varsayılan (merkez) depo**ya düşer; açıkken depolar arası transfer (301/303) etkinleşir.

İlgili ekranlar: Bakiyeler, Hareketler, Hareket-Yeni (manuel hareket), Depo-Transfer (301/303), Transfer (malzeme→malzeme 711/712), Sıfırlama (562).

## 2. Veri Modeli

### `stock_balances` (StockBalance — `models/inventory/stock_balance.py`)
| Alan | Tip | Not |
|---|---|---|
| `id` | UUID PK | |
| `material_id` | FK → `material_master` (CASCADE) | indexli |
| `warehouse_id` | FK → `warehouses` (RESTRICT) | indexli |
| `on_hand_quantity` | Numeric(18,4), default 0 | eldeki fiziksel stok |
| `reserved_quantity` | Numeric(18,4), default 0 | rezerve (satış siparişi) |
| `unit_of_measure_id` | FK → `units_of_measure` | bakiyenin sabit birimi |
| `last_movement_at` | DateTime nullable | |
| `updated_at` | DateTime (onupdate) | |

**Benzersizlik:** `uq_stock_balance_material_warehouse` → `(material_id, warehouse_id)` tek satır. Yani bir malzemenin her depoda **en fazla bir** bakiye satırı vardır.

**Kullanılabilir stok (available)** bir kolon değildir; türetilir: `available = on_hand_quantity - reserved_quantity` (`stock_service.py:149`, `balance_to_response`). Yanıt şemasında `available_quantity` olarak döner.

### `stock_movements` (StockMovement — `models/inventory/stock_movement.py`)
| Alan | Tip | Not |
|---|---|---|
| `id` | UUID PK | |
| `material_id` | FK → `material_master` (CASCADE) | |
| `warehouse_id` | FK → `warehouses` (RESTRICT) | |
| `movement_type` | String(3), indexli | SAP kodu (101, 261, 601…) |
| `quantity` | Numeric(18,4) | **DB'de daima pozitif**; yön koddan gelir |
| `unit_of_measure_id` | FK → `units_of_measure` | |
| `reference_type` | String(40) nullable | ör. `SALES_DELIVERY`, `DEPO_TRANSFERI` |
| `reference_id` | UUID nullable, indexli | kaynak belge/satır kimliği |
| `bom_header_id` | FK → `bom_headers` (SET NULL) | üretim hareketleri |
| `reversed_movement_id` | self-FK (SET NULL) | iptal eden hareketin işaret ettiği orijinal |
| `note`, `movement_date`, `created_at`, `created_by` | | |

**Önemli:** `stock_movements`'ta benzersizlik kısıtı (UniqueConstraint) **yoktur**. Aynı belge için çift hareket basılmasını engelleyen yapısal bir kilit yoktur; idempotency uygulama katmanında `reversed_movement_id` taranarak sağlanır (örn. 101→102 için `find_102_reversing`). **DOĞRULANMALI:** eşzamanlı (race) çift teyit/teslimat senaryosunda DB seviyesinde koruma yok (bkz. QA ÜR-2/sistem-zayif-yonler.md).

### `warehouses` (Warehouse — `models/inventory/warehouse.py`)
- `code` (unique, `uq_warehouses_code`), `name`, `is_active`, `is_default`, `branch_id` (FK → branches RESTRICT), `address`, `sort_order`.
- "MAIN" kodu sistem merkez deposu için ayrılmıştır; oluşturmada reddedilir.

### `material_warehouses` (MaterialWarehouse — `models/inventory/material_warehouse.py`)
- Malzeme↔depo kapsamı; `(material_id, warehouse_id)` unique. Varsayılan depo `material_master.default_warehouse_id`'de tutulur.
- **Not:** Şube-bazlı izin kontrolü aslında `MaterialBranch` (malzeme↔şube) üzerinden yapılır, bu tablodan değil (`_assert_material_allowed_in_warehouse`).

### `sales_stock_reservations` (SalesStockReservation — `models/sales/sales_stock_reservation.py`)
- Satış siparişi rezervasyon defteri. `sales_order_id`, `sales_order_line_id`, `material_id`, `warehouse_id`, `unit_of_measure_id`, `quantity_open`, `status` ("open"/"closed"). **Stok hareketi oluşturmaz**; yalnız `stock_balances.reserved_quantity`'i günceller.

## 3. İş Kuralları & Doğrulamalar

### Bakiye güncelleme akışı (`_post_movement_internal`, stock_service.py:531-640)
1. Hareket türü kataloğa göre doğrulanır (`get_movement_def`); geçersizse 400.
2. 301/302/303/304 yalnız çoklu depo açıkken; 301/303 için `warehouse_id` zorunlu.
3. Malzeme bulunur; `bundle_type == "DYNAMIC"` ise stok hareketi tutulmaz (400).
4. Birim geçerli mi; miktar > 0 (değilse 400 — şema da `gt=0` zorlar).
5. İptal hareketleri (102, 123, 132, 202, 262, 302, 304, 502, 552, 562, 602, 604) için `reversed_movement_id` zorunlu; orijinal hareketin türü/malzemesi/**miktarı birebir** eşleşmeli (562 istisna: orijinalsiz de girilebilir = sayım/açılış düzeltmesi).
6. Depo çözümlenir, malzemenin o deponun şubesinde tanımlı olduğu doğrulanır.
7. Bakiye yoksa yaratılır (`_get_or_create_balance`); **hareket birimi bakiye birimiyle aynı olmalı** (400).
8. `delta = quantity * stock_effect`; `new_on_hand = on_hand + delta`.
9. `new_on_hand < 0` ve malzemede `allow_negative_stock` kapalıysa → **409 "Yetersiz stok"**.
10. Hareket basılır, bakiye + `last_movement_at` güncellenir, flush.

### Hareket Tipi → Bakiye Etkisi (yön)
`stock_effect` sabiti `core/movement_types.py`'da tanımlı. DB'deki `quantity` daima pozitif; etki = `quantity × stock_effect`.

| Kod | Açıklama | Yön | İptal kodu | Manuel? |
|---|---|:---:|:---:|:---:|
| 101 | Satınalma ile mal girişi | **+** | 102 | hayır |
| 102 | 101 iptali | **−** | — | hayır |
| 122 | Satınalma iadesi (mal kabul iadesi) | **−** | 123 | hayır |
| 123 | 122 iptali | **+** | — | hayır |
| 131 | Üretimden mal girişi | **+** | 132 | hayır |
| 132 | 131 iptali | **−** | — | hayır |
| 261 | Üretim için malzeme çıkışı | **−** | 262 | hayır |
| 262 | 261 iptali | **+** | — | hayır |
| 601 | Satış teslimat çıkışı | **−** | 602 | hayır |
| 602 | 601 iptali (iade) | **+** | — | hayır |
| 603 | Satış iadesi (kısmi/tam) mal girişi | **+** | 604 | hayır |
| 604 | 603 iptali | **−** | — | hayır |
| 301 | Depolar arası transfer (çıkış) | **−** | 302 | hayır |
| 303 | Depolar arası transfer (giriş) | **+** | 304 | hayır |
| 711 | Malzeme transferi çıkışı | **−** | — | hayır |
| 712 | Malzeme transferi girişi | **+** | — | hayır |
| 501 | Siparişsiz mal girişi | **+** | 502 | **evet** |
| 561 | Açılış stoku / sayım düzeltme (+) | **+** | 562 | **evet** |
| 562 | 561 iptali / sayım düzeltme (−) | **−** | — | **evet** |
| 551 | Hurda / fire çıkışı | **−** | 552 | **evet** |
| 201 | Maliyet merkezine malzeme çıkışı | **−** | 202 | **evet** |

`POST /stock/movements` (manuel uç) yalnız `is_manual=True` türleri kabul eder; ayrıca 101/102 (yalnız mal kabul belgesi üzerinden) ve 301–304 (yalnız warehouse-transfer akışı) açıkça reddedilir (`post_movement`, stock_service.py:266-277).

### Negatif stok
- Tek kapı: `new_on_hand < 0 and not mat.allow_negative_stock` → 409. Yani `allow_negative_stock=True` ise stok eksiye düşebilir.
- **Kapı `on_hand` üzerinden uygulanır, `available` üzerinden değil.** Manuel çıkış / transfer çıkış gibi noktalarda `available` (rezerv düşülmüş) kontrolü ek olarak yapılır (transfer 711/712 ve depo-transfer 301/303 `available = on_hand − reserved` bakar), ama 601 satış çıkışı `_post_movement_internal` içinde yalnız `on_hand`'a bakar; rezerv koruması teslimat servisinde ayrıca yapılır (bkz. §5).

### Transfer mantığı (iki bacaklı)
- **Depolar arası transfer** (`post_warehouse_transfer`): çoklu depo zorunlu; kaynak≠hedef; her iki depo aktif; malzeme her iki deponun şubesinde tanımlı; `available ≥ quantity` (negatif kapalıysa). Ortak `transfer_ref` UUID ile **301 (çıkış) + 303 (giriş)** çift hareket basar.
- **Malzeme transferi** (`transfer_stock`): aynı depoda iki *farklı malzeme* arası; kaynak≠hedef; kaynakta `available ≥ quantity`. **711 (çıkış) + 712 (giriş)** çift hareketi `MALZEME_TRANSFERI` referansı ile basar. DYNAMIC paket malzeme reddedilir.

### Sıfırlama mantığı (`reset_balance`, stock_service.py:732-771)
- Mevcut `on_hand`'ı 562 hareketi ile sıfıra çeker. `on_hand <= 0` ise işlem yapmaz (None döner).
- **S3 düzeltmesi:** `reserved_quantity > 0` ise **409** ile reddeder ("önce ilgili siparişleri teslim edin/iptal edin") — aksi halde hayalet rezervasyon (`reserved > on_hand`) oluşurdu.

### Diğer doğrulamalar
- Miktar: şema `gt=0, le=99999999999999.9999`; servis ayrıca `<=0` reddeder.
- Depo: pasif/geçersiz depo 400 (`_validate_warehouse`).
- Malzeme-şube uyumu: `all_branches=False` malzeme yalnız `MaterialBranch` satırı olan şubelerde stok kabul eder; varsayılan depo / PO teslimat deposu aynı şubedeyse istisna tanınır (`_assert_material_allowed_in_warehouse`).
- DYNAMIC paket malzeme: stok hareketi, transfer, rezervasyon tutulmaz.

## 4. API Yüzeyi

### Stok (`/api/v1/stock`, prefix `api/v1/stock.py`)
| METHOD path | Amaç |
|---|---|
| GET `/tenant-settings` | Çoklu depo bayrağını oku |
| PATCH `/tenant-settings` | Çoklu depo bayrağını aç/kapa |
| GET `/movement-types?manual_only=` | Hareket türü kataloğu |
| GET `/balances?skip&limit&warehouse_id&material_id` | Bakiye listesi (available türetilmiş) |
| GET `/balances/{material_id}?warehouse_id` | Tek malzeme bakiyesi (yoksa 404) |
| GET `/movements?material_id&warehouse_id&movement_type&date_from&date_to&skip&limit` | Hareket defteri (imzalı miktar) |
| POST `/movements` | Manuel hareket (yalnız is_manual türler; 101/102/301-304 reddedilir) |
| POST `/movements/batch` | **Çok-satırlı manuel hareket — tek transaction (all-or-nothing).** Her satır `post_movement`'tan geçer; biri 4xx alırsa tüm batch rollback. (2026-06-29) |
| POST `/warehouse-transfer` | Depolar arası transfer (301+303) |
| POST `/warehouse-transfer/batch` | **Çok-satırlı transfer — tek transaction (all-or-nothing).** (2026-06-29) |
| POST `/reset-balance` | Sıfırlama (562) |
| POST `/transfer` | Malzeme→malzeme transfer (711+712) |

### Depo (`/api/v1/warehouses`, `api/v1/warehouses.py`)
| METHOD path | Amaç |
|---|---|
| GET `` (`?active_only`) | Depo listesi — **çağrı başında `ensure_default_warehouse()` çalışır** (yoksa MAIN yaratır) |
| POST `` | Depo oluştur (MAIN kodu yasak, kod unique) |
| PATCH `/{warehouse_id}` | Güncelle (varsayılan/merkez depo değiştirilemez → 400) |
| POST `/{warehouse_id}/set-default` | **Daima 400** — varsayılan depo sistem yönetiminde, değiştirilemez |

Tüm uçlar `get_current_user` (JWT) + tenant header gerektirir. Hareket yanıtlarında `quantity` stok yönüne göre işaretlidir (giriş +, çıkış −), DB'deki pozitif değerden `movement_to_response` ile üretilir.

## 5. Modüller-Arası Kontratlar

### GELEN — stok hareketini KİM üretir
| Tetikleyici | Servis / metot | Hareket |
|---|---|---|
| Mal kabul (satınalma) | `PurchaseReceiptService` → `StockService.post_goods_receipt_movement` (purchase_receipt_service.py:451) | 101 (+) |
| Mal kabul iptali | `PurchaseReceiptService` → `reverse_goods_receipt_101` (:1056) | 102 (−) |
| Satınalma iadesi | `PurchaseReceiptService` → `post_purchase_return_122` (:1550) | 122 (−), iptal 123 |
| Satış teslimat | `SalesDeliveryService`/`SalesInvoiceService` → `post_sales_delivery_601` (sales_delivery_service.py:979, sales_invoice_service.py:1404/1725) | 601 (−) + rezerv düşümü |
| Satış teslimat iptali | `SalesDeliveryService._reverse_delivery_stock_movements` → `post_movement(602)` | 602 (+) |
| Satış iade faturası / iade teslimatı | `post_sales_credit_note_603` / `post_return_delivery_603` | 603 (+) |
| Üretim teyidi (ÜR) | `ProductionService` / `BomService` → `apply_internal_movements` (production_service.py:1490, bom_service.py:495/572) | 261 (−) bileşen + 131 (+) mamul |
| Üretim teyit storno | `ProductionService` → `reverse_production_movements` (:1592) | 262/132 |
| Manuel hareket | UI → `POST /stock/movements` → `post_movement` | 501/561/562/551/201… |

`post_goods_receipt_movement`, `post_sales_delivery_601`, `apply_internal_movements` vb. **yalnız ilgili modül servisinden** çağrılmak üzere tasarlanmıştır; manuel uç bunları reddeder.

### GİDEN — stok bakiyesini KİM okur/kontrol eder
- **Satış siparişi onayı (rezervasyon):** `SalesOrderService._ensure_order_reservations` → `apply_reservation_delta(+shortfall, enforce_available=False)` (sales_order_service.py:1121). `enforce_available=False` olduğu için rezervasyon **eldeki stoğu aşabilir** (talep rezervasyonu). Stok yönetimi kapalı malzemede rezerve edilmez.
- **Satış teslimatı (601):** `_consume_reservation_for_line` (sales_delivery_service.py:66-125) fiziksel sevk kapısıdır. 601 zaten `on_hand`'ı düşürdükten sonra: `on_hand_now < (reserved − bu satırın kendi açık rezervi)` ise **409** — yani bu teslimat *başka siparişlerin* rezervini tüketemez. (X-4 düzeltmesi.)
- **Üretim bileşen tüketimi (261):** confirm sırasında `available = on_hand − reserved` kapısı (`production_service.py:1454`) → bileşen stoğu eksiye düşmez (negatif kapalıysa).

### Rezervasyon (available vs reserved)
- Ayrım **vardır**: `on_hand_quantity` (fiziksel) ve `reserved_quantity` (rezerve) ayrı kolonlar; `available = on_hand − reserved` türetilir.
- `apply_reservation_delta` rezervi artırır/azaltır, **hareket basmaz**. `delta>0 & enforce_available` ise `available ≥ delta` kontrolü yapar (negatif kapalıysa).
- Akış: sipariş onayı `reserved += shortfall` (enforce kapalı) → teslimatta 601 `on_hand −= qty` **ve** `reserved −= release_qty` (`post_sales_delivery_601` içinde eşzamanlı).

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

1. **Rezervasyon "tavsiye niteliğinde" (X-4 ailesi) — koddan kısmen düzeltilmiş.** Sipariş onayında rezervasyon `enforce_available=False` ile yapılır; 601 satış çıkışının kendi kapısı yalnız `on_hand`'a bakar. Çift tahsis (double-allocation) riski teslimat katmanındaki `_consume_reservation_for_line` 409 kapısıyla kapatılmıştır (`sales_delivery_service.py:89-103`). Kaynak: `surec-entegrasyon-test-raporu.md` (X-4, "düzeltildi"), `sistem-zayif-yonler.md`. **DOĞRULANMALI:** kapı yalnız "bu satırın kendi açık rezervi dışındaki rezervler" mantığıyla; eşzamanlı iki teslimatta DB kilidi olmadığından race riski açık.
2. **Üretimde release-zamanı rezervasyon yok (ÜR-1).** Üretim emri release'i bileşeni rezerve etmez; yalnız confirm anında `available` kapısı vardır. Stok eksiye düşmez ama planlama görünürlüğü zayıf; iki emir aynı stoğu "yeterli" görebilir. Kaynak: `surec-entegrasyon-test-raporu.md:29-33` (yeniden sınıflandı: stok-bug değil, planlama).
3. **Açık rezervli stok sıfırlama (S3) — düzeltildi.** `reset_balance` artık `reserved > 0` iken 409 atar (`stock_service.py:748-753`). Kaynak: `edge-negatif-test-raporu.md:22-29`.
4. **Çoklu depo körlüğü (üretim).** Bileşen yeterlilik/261 yalnız `order.warehouse_id`'de hesaplanır; başka depodaki stok görülmez → gereksiz alt-emir/PR ve teyitte 409. Kaynak: `sistem-zayif-yonler.md:65`.
5. **Birim çapraz-doğrulama (X-5) — düzeltildi.** Stok hareketinde birim, **bakiye birimiyle birebir aynı olmalı** (`stock_service.py:605-609`); dönüştürme yok. Mal kabul/stok hareketinde uyumsuz birim reddedilir (U1/U2 negatifleri geçti). Ancak `_post_movement_internal` malzemenin base/stock biriminden farklı (ama eşit) bir birim gönderilirse bunu yalnız "bakiye birimine eşit mi" diye kontrol eder; ilk hareket bakiye birimini belirlediğinden yanlış ilk birim kalıcılaşabilir. **DOĞRULANMALI.**
6. **Stok değerleme/raporu uç noktası yok (G-1).** Toplam stok değeri elle `bakiye × ort.alış` türetilir. Kaynak: `sistem-zayif-yonler.md:87`.
7. **Kod kokusu — eşzamanlılık:** `stock_movements`/`stock_balances` üzerinde satır kilidi (SELECT ... FOR UPDATE) veya hareket idempotency için DB unique kısıtı görülmedi. Çift basım koruması yalnız uygulama içi `reversed_movement_id` taramasıyla. **DOĞRULANMALI** (race koşulları).
8. **Varsayılan depo bağımlılığı:** `_get_default_warehouse_id` varsayılan depo yoksa 500 atar. `list_warehouses` çağrısı `ensure_default_warehouse` ile bunu oluşturur, ama stok uçları depo listesini çağırmadan erişilirse (ör. doğrudan POST /movements) merkez depo henüz yoksa 500 riski. **DOĞRULANMALI.**

### 2026-06-29 QA turu (kaynak: `reports/stok-qa-2026-06-29.md` + `-retest.md`)
9. **[YÜKSEK] Çok-satırlı manuel hareket atomik değildi — ÇÖZÜLDÜ.** `StockMovementWorkspace` her satır için ayrı HTTP/tx atıyordu → 3. satırda 409 olursa ilk satırlar commit'li kalıyordu (kısmi belge, R-1). Düzeltme: `POST /movements/batch` + `/warehouse-transfer/batch` (tek transaction, all-or-nothing); frontend tek çağrı. Atomiklik `get_db_session` request-sonu commit / exception-rollback'ten yapısal olarak kesin. **NOT:** canlı kanıt backend restart gerektirir (eski süreçte uç 404). *Kaynak: `stock.py` batch route'ları; `db/session.py:58-61`.*
10. **[ORTA] COUNT sistem-miktarı yanlış depodan okunuyordu — ÇÖZÜLDÜ.** `addMaterial` artık `getBalance(m.id, {warehouse_id: sourceWh||destWh})` ile okuyor (okuma = yazma deposu). **Kalan DÜŞÜK:** sayım deposu satır eklendikten sonra değişirse `system` re-fetch edilmiyor (multi-warehouse'ta latent). *Kaynak: `StockMovementWorkspace.tsx:213-218`.*
11. **[ORTA] Yanıltıcı "varsayılan depo" toggle'ı — ÇÖZÜLDÜ.** `WarehouseCreateWizard`'daki toggle `set_default`'u çağırıyordu (daima 400, hata yutuluyordu); toggle + çağrı + ölü state/import kaldırıldı. *Kaynak: `WarehouseCreateWizard.tsx`.*

## 7. Test Girdileri & Edge Case'ler

- **Negatif/0 miktar:** `quantity <= 0` → 400 (şema + servis). Edge S2 geçti.
- **Kaynak=hedef transfer:** malzeme transferinde (711/712) ve depo transferinde reddedilir → 400. Edge S1 geçti.
- **Yetersiz stok, negatif kapalı:** 601/261/transfer → 409.
- **Yetersiz stok, `allow_negative_stock=True`:** geçer, `on_hand` eksiye düşer.
- **İptal hareketi miktar uyuşmazlığı:** 102/262/… orijinalden farklı miktar → 400.
- **102 çift iptal:** aynı 101 için ikinci 102 → 409 (`find_102_reversing`).
- **Birim uyumsuzluğu:** bakiye birimi ≠ hareket birimi → 400; KG malzemeye LT hareketi reddedilir (U1/U2).
- **Çoklu depo kapalıyken 301/303:** 400.
- **301/303'te `warehouse_id` boş:** 400.
- **DYNAMIC paket malzeme:** stok hareketi/transfer/rezervasyon → 400.
- **Rezervli stok sıfırlama:** `reserved > 0` → 409 (S3).
- **Pasif depo:** hareket/transfer → 400.
- **Malzeme deponun şubesinde tanımlı değil:** 400.
- **Rezerve stoğu başka siparişe sevk:** teslimatta 409 (X-4 kapısı).
- **MAIN kodu ile depo oluşturma / varsayılan depo düzenleme / set-default:** 400.
- **DOĞRULANMALI:** eşzamanlı (race) çift teslimat/teyit; aşırı büyük miktar (`> 99999999999999.9999`) şema reddi; varsayılan depo yokken doğrudan hareket.

## 8. Kaynak Dosyalar

**Backend modeller**
- `ERP-Backend/backend/app/models/inventory/stock_balance.py`
- `ERP-Backend/backend/app/models/inventory/stock_movement.py`
- `ERP-Backend/backend/app/models/inventory/warehouse.py`
- `ERP-Backend/backend/app/models/inventory/material_warehouse.py`
- `ERP-Backend/backend/app/models/sales/sales_stock_reservation.py`
- `ERP-Backend/backend/app/db/base.py` (TenantBase)

**Backend servis / çekirdek**
- `ERP-Backend/backend/app/services/stock_service.py`
- `ERP-Backend/backend/app/services/warehouse_service.py`
- `ERP-Backend/backend/app/services/tenant_stock_settings_service.py`
- `ERP-Backend/backend/app/core/movement_types.py`
- `ERP-Backend/backend/app/api/deps.py` (tenant scoping, get_stock_service)

**Modüller-arası çağıranlar**
- `ERP-Backend/backend/app/services/purchase_receipt_service.py` (101/102/122)
- `ERP-Backend/backend/app/services/sales_delivery_service.py` (601/602/603, _consume_reservation_for_line)
- `ERP-Backend/backend/app/services/sales_invoice_service.py` (601/603/rezerv)
- `ERP-Backend/backend/app/services/sales_order_service.py` (_ensure_order_reservations)
- `ERP-Backend/backend/app/services/production_service.py`, `bom_service.py` (261/131)

**API & şema**
- `ERP-Backend/backend/app/api/v1/stock.py`
- `ERP-Backend/backend/app/api/v1/warehouses.py`
- `ERP-Backend/backend/app/schemas/stock.py`

**Frontend**
- `ERP-Frontend/src/features/stock/services/stockApi.ts`, `warehouseApi.ts`
- `ERP-Frontend/src/features/stock/components/StockMovementWorkspace.tsx`, `WarehouseCreateWizard.tsx`
- `ERP-Frontend/src/app/(dashboard)/dashboard/stock/{bakiyeler,hareketler,hareket-yeni,depo-transfer,transfer,sifirlama}/page.tsx`

**QA raporları**
- `docs/qa/surec-entegrasyon-test-raporu.md` (X-4, X-5, ÜR-1)
- `docs/qa/sistem-zayif-yonler.md` (çoklu depo, G-1, ÜR-1/2)
- `docs/qa/edge-negatif-test-raporu.md` (S1, S2, S3)
- `docs/qa/ofu-tekstil-uctan-uca-analiz.md`
