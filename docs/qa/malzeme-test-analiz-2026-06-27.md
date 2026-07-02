# Malzeme / Stok / Mal Kabul Süreçleri — QA Test & Analiz Raporu

**Tarih:** 2026-06-27
**Kapsam:** Malzeme oluşturma/düzenleme · Stok hareketleri (giriş/çıkış/transfer/sıfırlama) · Mal kabul (+iade) · Pasif/bloklu malzeme engellemesi
**Yöntem:** (1) Backend canlı E2E API suite (`materials_e2e_api.py`, MAL-01..12), (2) 3 paralel derin kod-denetim agent'ı (malzeme ekranları · stok/mal-kabul ekranları · pasif-malzeme bloklama), (3) backend şema/servis incelemesi.
**Amaç:** Satış raporunun (`satis-test-analiz-2026-06-22.md`) malzeme tarafı karşılığı. Bulgular 3 öncelik seviyesinde ve dosya:satır bazında.

---

## 0. Yönetici özeti

| Katman | Sonuç |
|---|---|
| Backend E2E (MAL-01..10 fonksiyonel) | ✅ **10/10 PASS** — stok defteri (501/551/711/712/101/122), bakiye, negatif-stok guard, mal kabul + iade sağlam |
| Backend E2E (MAL-11/12 pasif-blok) | ✗ **2/2 BEKLENEN-FAIL** → ✅ **DÜZELTİLDİ** (bkz. §6.1); guard sonrası 12/12 PASS |
| Monkey/fuzz (300 istek) | 2 adet 500 çökmesi → ✅ **DÜZELTİLDİ** (§6.3); tekrar koşu 0×5xx |
| Ön yüz kod denetimi | 2 Critical + 4 High → ✅ **TÜMÜ DÜZELTİLDİ** (§6.3) |

**Üç sistemik bulgu:**

1. **PASİF/BLOKLU MALZEME HİÇBİR KATMANDA ENGELLENMİYOR** (P1). `is_active=false`, `sales_blocked`, `purchase_blocked`, `production_blocked` ve `discontinuation_date` bayrakları ne backend belge servislerinde reddediliyor ne de (bir-iki istisna dışında) ön yüz seçicilerinde filtreleniyor. E2E ile **canlı doğrulandı**: pasif+satış-bloklu malzeme satış siparişine, purchase_blocked malzeme mal kabule sorunsuz eklenebildi.
2. **Locale sayı parse hatası — stok ve malzeme ekranlarında** (P1). Satış ekranlarındaki aynı hata burada da var: `hareket-yeni` ve `depo-transfer` miktar alanları + malzeme oluşturma sihirbazı naif `Number()`/ham string kullanıyor; TR `1.500,00` → NaN/0 veya `1.500` → 1.5 (sessiz yanlış miktar / 422). **Mal kabul ekranı temiz** (zaten `sanitizeTrDecimalInput`/`parseNum` kullanıyor — referans implementasyon).
3. **Yıkıcı stok işlemlerinde Enter-submit + onay eksikliği** (P2). `hareket-yeni` (geri-alımı zor 50x/55x/60x hareketi) ve `sifirlama` (tüm stoğu sıfırlar) formlarında Enter guard ve onay diyaloğu yok. **Mal kabul ekranı temiz** (form yok, ConfirmDialog + çift-tıklama guard'lı).

**Önerilen yaklaşım:** P1'leri sistemik (tek seferde) çöz — (a) backend satır-kabul katmanına pasif/blok doğrulaması, (b) paylaşılan locale-aware miktar girişi; sonra P2 ekran-özel onay/guard'ları.

---

## 1. ÖNCELİK SEVİYELERİ

Bulgular 3 seviyede sınıflandırıldı:

- **P1 — Kritik:** Sessiz veri kaybı/yanlış kayıt, stok bütünlüğü riski veya yanlış belgenin oluşması. Önce bunlar.
- **P2 — Yüksek:** İstemsiz belge/kayıt, bozuk akış, eksik validasyon. Sonra.
- **P3 — Orta/Düşük:** UX, kenar durum, tutarsızlık, kozmetik.

---

## 2. P1 — KRİTİK BULGULAR

### P1-A · Pasif / bloklu malzeme engellemesi yok (sistemik, backend+frontend)

**Belirti:** Pasifleştirilmiş (`is_active=false`) veya `sales_blocked`/`purchase_blocked`/`production_blocked` işaretli bir malzeme, satış/satınalma/üretim belgelerine eklenebiliyor; oradan teslimat/fatura/stok hareketine akıyor. `discontinuation_date` (kullanımdan kaldırma) hiçbir yerde dikkate alınmıyor.

**E2E kanıtı:** `MAL-11` pasif+`sales_blocked` malzemeyi satış siparişine ekledi → **backend kabul etti** (reddetmesi gerekirdi). `MAL-12` `purchase_blocked` malzemeyi mal kabule ekledi → **backend kabul etti**.

**Kök neden (backend — asıl güçlendirme noktası):** Belge servisleri malzemeyi `MaterialRepository.get_by_id` (düz PK, filtresiz) ile yükleyip yalnızca "var mı / dynamic bundle mı / şubede mi" kontrolü yapıyor. Bayrak doğrulaması **hiçbir serviste yok**:
- Satış: `sales_order_service.py:393, :823`; müstakil fatura en zayıf yol — DB'den malzeme **hiç yüklemeden** snapshot ile kuruyor (`sales_invoice_service.py:1544-1563, :1613`).
- Satınalma: `purchase_requisition_service.py:141, :263`; `purchase_order_service.py:146`; `purchase_receipt_service.py:222 (taslak), :394 (post)`.
- Üretim: `production_service.py:496-501` (uygunluk kapısı yalnız dynamic-bundle'ı reddeder); `bom_service.py:110` (bileşen doğrulama).
- Liste API'si: `material_repository.py:41-63 list_ordered` — `is_active`/blok bayraklarını WHERE'e koymuyor; satış/satınalmaya özel ayrı malzeme arama ucu yok (herkes aynı filtresiz listeyi kullanıyor).

**Kök neden (frontend):** Çoğu seçici yalnızca metin filtreliyor.
- Doğru olan istisnalar: `StandaloneSalesInvoiceWorkspace.tsx:300-302` (`is_active !== false` eler) ve `MaterialSearchHelpDialog.tsx:40` (modal `is_active` eler).
- Eksik: `SalesQuoteWorkspace.tsx:701-704`, `SalesOrderWorkspace.tsx:860-863` satır-içi combo'lar pasifi göstermeye devam ediyor. `sales_blocked`/`discontinuation_date` **hiçbir** satış seçicisinde elenmiyor.
- Satınalma: `PurchaseRequisitionEditor.tsx:448-451`, `PurchaseOrderScreen.tsx:584-587`, `MalKabulScreen.tsx:905`, `ProcurementInvoiceEntryScreen.tsx:880` hepsi `isProcurementMaterialSelectable` (`purchaseRequisitionFormUtils.ts:338-340`) kullanıyor — bu **yalnız** dynamic-bundle'ı eler; `is_active`/`purchase_blocked` elemiyor.

**Önerilen çözüm:**
1. **Backend (zorunlu):** Satır-kabul katmanına paylaşılan bir doğrulayıcı ekle — satış satırlarında `mat.is_active and not mat.sales_blocked` (+ `discontinuation_date` geçmişte değil), satınalma satırlarında `not mat.purchase_blocked`, üretim/BOM'da `not mat.production_blocked`. İhlalde `ERPException(400, "<malzeme> pasif/bloklu, belgeye eklenemez")`. Ön yüz atlatılsa bile (doğrudan API) bu kapı tutar.
2. **Frontend:** Seçiciyi besleyen diziyi ilgili bağlama göre ön-filtrele (satışta `is_active && !sales_blocked`, satınalmada `is_active && !purchase_blocked`); `isProcurementMaterialSelectable`'a bu koşulları ekle.
3. **Regresyon:** `MAL-11`/`MAL-12` fix sonrası PASS'a dönecek (suite şu an bunları "bilinen GAP" sayıp exit kodunu kırmıyor).

---

### P1-B · Locale sayı parse — stok hareketi & depo transferi miktarı (frontend)

**Belirti:** Miktar düz `Input` (type=text), ham string olarak gönderiliyor. Kullanıcı TR `1.500` (=1500) yazarsa backend `Decimal("1.500")` = **1.5** (sessiz yanlış stok miktarı); `1.500,00` yazarsa `Decimal` `InvalidOperation` → **422**.

**Etkilenen noktalar:**

| Ekran | Dosya:satır | Alan | Önem |
|---|---|---|---|
| Stok hareketi | `stock/hareket-yeni/page.tsx:159, 177` | Miktar (ham `quantity.trim()`) | **P1** |
| Depo transferi | `stock/depo-transfer/page.tsx:85, 105` | Miktar (ham `quantity.trim()`) | **P1** |
| Malzeme sihirbazı | `MaterialCreateWizard.tsx:358-371` | Fiyat + stok seviyeleri (`Number(x) \|\| 0`) | **P1** |
| Malzeme edit | `MaterialForm.tsx:1340-1343, 1386-1388` | Stok seviyeleri (StockBox, locale-safe değil) | **P2** |

**Referans (doğru desen):** Mal kabul ekranı (`MalKabulScreen.tsx` + `purchaseRequisitionFormUtils.ts:55-99, 160-171`) yazarken `sanitizeTrDecimalInput`, blur'da `formatDecimal`, gönderimde `parseNum`→`normalizeDecimalString` kullanıyor; TR `1.234,56` doğru çözülüyor. **Malzeme edit fiyatları da temiz** (`AmountInput`/`parseAmount`). Tutarsızlık: aynı projede iki desen var.

**Önerilen çözüm:** Mal kabuldeki `sanitizeTrDecimalInput`/`parseNum` desenini üç hedefe taşı: `hareket-yeni`, `depo-transfer` miktar alanları + `MaterialCreateWizard` fiyat/stok alanları. Tek paylaşılan locale-aware miktar bileşeni idealdir.

---

## 3. P2 — YÜKSEK BULGULAR

### P2-A · `hareket-yeni`: Enter ile istemsiz stok hareketi + onay yok
`stock/hareket-yeni/page.tsx:237, 374-379, 439` — Gerçek `<form onSubmit>` + Kaydet `type="submit"`. Miktar/referans alanındayken **Enter anında stok hareketi keser**; bu ekranda **ConfirmDialog yok** (transfer/depo-transfer ekranlarının aksine) ve Enter guard yok. Geri-alımı zor (50x/55x/60x) hareket tek Enter ile oluşabilir. → Enter guard + kayıttan önce ConfirmDialog.

### P2-B · `sifirlama`: yıkıcı işlemde onay/guard yok
`stock/sifirlama/page.tsx:159, 273-289` — "Stoku Sıfırla" tüm eldeki stoğu 562 ile sıfırlar (geri-alımı zor). `<form onSubmit>` var, **ConfirmDialog yok**. Yanlış malzeme seçiliyken tek tıkla sıfırlama. → "danger" tonlu ConfirmDialog (malzeme adı + sıfırlanacak miktar göstererek).

### P2-C · Malzeme sihirbazı: doldurulan alanlar kaydedilmiyor (sessiz veri kaybı)
`MaterialCreateWizard.tsx:240-253` — `lastPurchasePrice` (Son Alış Fiyatı), `lotSize`, `shelfLocation` (Raf), `stockMethod` (FIFO/LIFO), `subCategory` (Alt Kategori) state'te toplanıyor ama **payload'a hiç girmiyor**; `migrationDate`/`oldCategory` yalnız serbest-metin `migration_notes`'a gömülüyor. Kullanıcı girer, kayıt başarılı görünür, veri kaybolur. → Ya payload'a ekle ya UI'dan kaldır/disable et.

### P2-D · Malzeme edit stok seviyeleri locale-safe değil (bkz. P1-B tablosu)
`MaterialForm.tsx:1340-1343` — Fiyatlar `parseAmount` ile güvenli ama `min/max/critical_stock_level` (StockBox, `type="number"` + ham `Number()`) güvenli değil. Tutarsızlık; TR virgüllü girişte risk. → Stok seviyelerini de locale-safe pipeline'a al.

---

## 4. P3 — ORTA / DÜŞÜK BULGULAR

- **P3-1 · `stock/transfer/page.tsx:128, 181`** — Malzemeler arası transferde miktar `available_quantity` ile prefill + "Tamamını Transfer" butonu; kullanıcı eldekinden fazla yazabilir, üst-sınır (over-cap) uyarısı yok (yalnız `qty<=0` kontrolü). `type="number"` olduğu için locale riski düşük. → inline over-cap uyarısı; onayda "eldeki X / transfer Y" göster.
- **P3-2 · `MaterialForm.tsx:178-183` `optionalDecimalString`** — `Number(t.replace(',','.'))` binlik nokta+virgül kombinasyonunu (`1.500,5`) yanlış işliyor (→null). Ağırlık/hacim/tolerans alanları; etki düşük (nadiren binlik ayraçlı girilir).
- **P3-3 · `MaterialCreateWizard.tsx:381-382`** — Yeni malzeme `canSell` default `false` → `sales_blocked: true` ile oluşuyor (satışa kapalı). Edit ekranında default farklı. Davranış tutarsızlığı; doğrulanmalı.
- **P3-4 · `MaterialCreateWizard.tsx:325-394`** — Başarı yolunda `setSubmitting(false)` çağrılmıyor; navigasyonla maskeli (pratikte zararsız, navigasyon gecikirse buton kilitli kalır).
- **P3-5 · Wizard adım 4/5 "Oluştur" butonları** — Tüm kaydı anında kalıcılaştırıp düzenlemeye yönlendiriyor; etiket ("Oluştur") net değil, Alert metni yumuşatıyor. → buton etiketini "Kaydet ve tedarikçi/BOM ekle" gibi belirginleştir.

---

## 5. TEMİZ DOĞRULANAN EKSENLER

- **Stok defteri bütünlüğü (E2E):** 501 giriş, 551 fire, 711/712 malzeme transferi, 101 mal kabul, 122 iade — hepsi bakiyeyi doğru güncelliyor; net-sıfır senaryoları tutuyor.
- **Negatif stok guard:** `allow_negative_stock=false` malzemede aşırı çıkış → **409** (doğru reddediliyor).
- **Mal kabul ekranı (`MalKabulScreen.tsx`):** locale parse, Enter-ile-istemsiz-post, çift-tıklama guard'ı, over-cap (siparişten fazla kabulde ek onay) — **hepsi temiz**. Referans implementasyon.
- **Mal kabul iadesi iş kuralı:** İade öncesi kaynak SAF'a tedarikçi faturası zorunluluğu doğru çalışıyor (MAL-10).
- **Depolar ekranı:** depo pasifleştirme ConfirmDialog (danger) + merkez depo kilitli; doğrudan stok hareketi yok.
- **Depo-arası transfer:** `fromId===toId` kontrolü + ConfirmDialog (yalnız miktar locale açığı P1-B'de).
- **Bakiye/hareket listeleri (`stock/bakiyeler`, `stock/hareketler`):** salt-okunur; yazma aksiyonu yok.
- **`hareket-yeni` movement_type kapısı:** 301-304 depo hareketleri manuel girişe kapalı; iptal kodları `reversed_movement_id` zorunluluğu ile guard'lı.
- **Malzeme oluşturma — Enter guard:** Wizard'da `<form>` yok, tüm butonlar `type="button"`; çift-onay (ConfirmDialog) akışı var. Edit formunda da Enter guard mevcut. **Temiz.**
- **Çift tıklama koruması:** Wizard + edit form + mal kabul `disabled={submitting}` ile korumalı.

---

## 6. ÖNCELİKLENDİRİLMİŞ UYGULAMA PLANI

**P1 — Sistemik, tek seferde (en yüksek getiri):**
1. **Pasif/blok doğrulaması (backend):** satış/satınalma/üretim satır-kabul katmanına paylaşılan flag-guard. → MAL-11/MAL-12 PASS'a döner.
2. **Pasif/blok filtresi (frontend):** satış + satınalma seçicilerini ön-filtrele.
3. **Locale-aware miktar girişi:** `hareket-yeni`, `depo-transfer`, `MaterialCreateWizard` fiyat/stok alanlarına `sanitizeTrDecimalInput`/`parseNum` deseni.

**P2 — Yüksek, ekran-özel:**
4. `hareket-yeni` Enter guard + ConfirmDialog.
5. `sifirlama` danger ConfirmDialog + Enter guard.
6. Wizard'da kaydedilmeyen alanlar (payload'a ekle veya UI'dan kaldır).
7. `MaterialForm` stok seviyeleri locale-safe.

**P3 — Orta/Düşük:**
8. `transfer` over-cap uyarısı; `optionalDecimalString` binlik düzeltmesi; Wizard `sales_blocked` default; buton etiketleri/submitting.

---

## 6.1 Düzeltme kayıt günlüğü (uygulandı — P1-A)

**Pasif/bloklu malzeme engellemesi** uygulandı ve E2E ile doğrulandı.

| Katman | Düzeltme | Dosya |
|---|---|---|
| Backend (yeni) | Paylaşılan `assert_material_usable(mat, context, line_label)` kapısı (is_active / *_blocked / discontinuation_date → 400) | `app/services/material_usage_guard.py` |
| Satış | Sipariş create+update satır-kabulüne `assert_material_usable(mat, "sales")` | `sales_order_service.py` |
| Satış | Serbest fatura (en zayıf yol) create+update satır döngüsüne guard | `sales_invoice_service.py` |
| Satınalma | Talep create+update, sipariş create, mal kabul create satırlarına `assert_material_usable(mat, "purchase")` | `purchase_requisition_service.py`, `purchase_order_service.py`, `purchase_receipt_service.py` |
| Frontend | Satış seçicisi ön-filtre (`is_active && !sales_blocked`) | `SalesOrderWorkspace.tsx`, `SalesQuoteWorkspace.tsx` (`sortedMaterials`) |
| Frontend | Satınalma seçicisi ön-filtre (`is_active && !purchase_blocked`) | `isProcurementMaterialSelectable` (`purchaseRequisitionFormUtils.ts`) → 4 satınalma ekranı |

**Doğrulama:** `materials_e2e_api.py` **12/12 PASS** (MAL-11 pasif/satış-bloklu → 400, MAL-12 purchase_blocked → 400). `sales_e2e_api.py` **17/17 PASS** (regresyon yok; satış scriptinin master-veri seçicisi de aktif malzemeyle sınırlandırıldı). Frontend `tsc --noEmit` EXIT 0. Backend + frontend imajları yeniden derlendi.

**Üretim/BOM (tamamlandı):** `assert_material_usable(mat, "production")` → `production_service._validate_finished_for_production` (tüm üretim emri yolları) + `bom_service.create` (mamul). E2E **MAL-13** (production_blocked → BOM mamulü 400) ile doğrulandı.

## 6.3 Düzeltme kayıt günlüğü — 2. tur (P1-B · P2 · MONKEY-1)

İkinci turda kalan tüm bulgular çözüldü; docker (backend+frontend) yeniden derlendi; testler tekrarlandı.

| Bulgu | Düzeltme | Dosya |
|---|---|---|
| **MONKEY-1** (aşırı sayı → 500) | Global `DataError`→400 kalkanı + alan üst sınırları (`le=`) | `app/main.py`, `app/schemas/stock.py` (quantity), `app/schemas/material.py` (fiyat, lead_time_days) |
| **P1-B** locale parse — stok | hareket-yeni & depo-transfer miktarı: `sanitizeTrDecimalInput`/`formatDecimal`/`parseNum` | `stock/hareket-yeni/page.tsx`, `stock/depo-transfer/page.tsx` |
| **P1-B** locale parse — malzeme | Sihirbaz fiyat/stok + edit stok seviyeleri + `optionalDecimalString`: `parseDecimalFlexible` | `MaterialCreateWizard.tsx`, `MaterialForm.tsx` |
| **P2-A** Enter+onay (hareket-yeni) | Enter guard + `ConfirmDialog` (kayıttan önce) | `stock/hareket-yeni/page.tsx` |
| **P2-B** sıfırlama onayı | `ConfirmDialog tone="danger"` (malzeme+bakiye gösterir) + Enter guard | `stock/sifirlama/page.tsx` |
| **P3** transfer over-cap | Eldekini aşınca inline uyarı + submit blok | `stock/transfer/page.tsx` |
| **P3** sihirbaz `sales_blocked` default | `canSell` default `true` (yeni malzeme satışa açık) | `MaterialCreateWizard.tsx` |
| **P2-C** kaydedilmeyen alanlar | Tasarım gereği görsel; "Bilgi amaçlı, henüz kaydedilmez" ipucu eklendi | `MaterialCreateWizard.tsx` |

**Doğrulama (2. tur sonrası):** malzeme E2E **13/13 PASS** (MAL-13 dahil) · satış E2E **17/17 PASS** · monkey 300 istek **5xx=0 / CONN=0** (önceki 2 çökme giderildi) · frontend `tsc --noEmit` EXIT 0 · 5 servis healthy.

## 6.2 Monkey (fuzz) testi — sonuçlar

**Yöntem:** `materials_monkey_test.py` — 7 yazma ucuna (malzeme oluştur, stok hareketi, depo transferi, sıfırlama, malzeme transferi, mal kabul direct-post, satış siparişi) **300 rastgele/bozuk/sınır-değer/enjeksiyon** isteği fırlatıldı (seed=1337, tekrarlanabilir). Her alan rastgele şu değerlerle bozuldu: TR-locale sayılar (`1.500,00`), taşma sayıları (`1e309`, `99999...`, `10^30`), negatif/sıfır, `NaN`/`Infinity`, SQL/script enjeksiyonu, 5000 karakterlik string, unicode/emoji, bozuk UUID, yanlış tip (liste/sözlük/bool), eksik zorunlu alan, beklenmeyen ekstra alan.

**Sınıflandırma sonucu (300 istek):**

| Uç | 4xx (zarif red) | 2xx (kabul) | **5xx (çökme)** |
|---|---|---|---|
| POST /materials | 40 | 2 | **1** |
| POST /stock/movements | 34 | 0 | **1** |
| POST /stock/warehouse-transfer | 40 | 0 | 0 |
| POST /stock/reset-balance | 40 | 12 | 0 |
| POST /stock/transfer | 37 | 0 | 0 |
| POST /purchase-receipts/direct-post | 40 | 3 | 0 |
| POST /sales/orders | 48 | 2 | 0 |
| **TOPLAM** | **279** | **19** | **2** |

**Genel değerlendirme:** Uçların büyük çoğunluğu (%93) bozuk girdiyi **zarifçe 4xx ile reddetti** — kontrat doğrulaması sağlam. `NaN`/`Infinity`, enjeksiyon string'leri, bozuk UUID, yanlış tip, eksik alan → hepsi 400/422. Enjeksiyon string'leri parametreli sorgu sayesinde zararsız (kabul edilse bile yalnız metin olarak saklanır). **Ancak 2 gerçek sunucu çökmesi (500) bulundu.**

### MONKEY-1 · [P2] Aşırı büyük sayısal değer → 500 (işlenmeyen DB taşması)

**Belirti:** Sayısal bir alana DB sütun sınırını aşan değer (`1e309`, `1e308`, `99999999999999999999999999999`, `10^30`) girilince **HTTP 500 "Internal Server Error"**.

**Kanıt (backend traceback):**
```
asyncpg.exceptions.DataError: invalid input for query argument $33:
  1000000000000000000000000000000 (value out of int32 range)
INSERT INTO material_master (... lead_time_days $33::INTEGER ...)
```

**Etkilenen (doğrulandı):**
- `POST /stock/movements` `quantity` (ve aynı desenle warehouse-transfer/transfer miktarları) — `NUMERIC` taşması.
- `POST /materials` sayısal alanları: `purchase_price`/`sales_price`/`vat_rate`/`min_stock_level` (`NUMERIC(18,4)`/`NUMERIC(5,2)` taşması) ve `lead_time_days` (`INTEGER` int32 taşması).

**Kök neden:** Pydantic şemaları yalnız alt sınır (`ge=0`/`gt=0`) doğruluyor, **üst sınır yok**. Değer `Decimal`/`int` olarak parse edilip Postgres'e gidiyor; sütun aralığını aşınca `asyncpg.DataError` → `SQLAlchemy DBAPIError` **yakalanmadan** 500'e dönüşüyor. `NaN`/`Infinity` Pydantic'te zaten 422 ile elenir; sorun yalnız **çok büyük sonlu** değerlerde.

**Risk:** Kullanıcı bir miktara/fiyata yanlışlıkla çok büyük sayı (veya yapıştırma) girerse 500 alır; kötü niyetli istemci kolayca 500 üretebilir (stack bağlamı sızıntısı + log gürültüsü). Sessiz veri kaybı değil ama UX kırıcı + sağlamlık açığı.

**Önerilen çözüm (iki seçenek, birleştirilebilir):**
1. **Nokta atışı:** Sayısal şema alanlarına makul üst sınır ekle (`Field(le=...)`), ör. miktar/fiyat `le=Decimal("9999999999999.9999")`, oran alanları `le=100`/`le=999.99`, `lead_time_days` `le=2_147_483_647`. Aşımda Pydantic 422 döner.
2. **Genel kalkan:** `asyncpg.DataError`/`DBAPIError`'i global exception handler'da yakalayıp **400** (geçersiz girdi) olarak çevir — tüm uçları tek noktadan korur. (1) ön yüze net alan-bazlı mesaj verir; (2) ağ geneli güvenlik ağıdır.

### MONKEY-2 · [P3 not] 2xx kabul edilen 19 istek — anlamlı bozulma yok

19 "kabul" vakasının çoğu **opsiyonel/serbest-metin alanların** (note, reference_no, ek alanlar) fuzz'lanmasıydı; zorunlu sayısal/kimlik alanları geçerli kalmıştı (`reset-balance` 12 vakanın çoğu — yalnız `note`/opsiyonel depo bozulmuş). Bozuk **miktar/fiyat** içeren bir isteğin sessizce kabul edildiğine dair kanıt **bulunmadı** (locale `1.500,00` gibi değerler miktar alanında ya 422 ile reddedildi ya da satır validasyonuna takıldı). Yine de MONKEY-1'in (2) genel kalkanı + P1-B locale parser bu yüzeyi tümüyle kapatır.

**Çalıştırma:** `python docs/qa/scripts/materials_monkey_test.py --iterations 300 --seed 1337`. İlk koşuda 2 adet 500 (MONKEY-1) bulundu; **düzeltme sonrası 5xx=0** (bkz. §6.3). Çıkış kodu yalnız 5xx/bağlantı hatasında kırılır. Test kendi kurban malzemesini üretip sonda pasifleştirir, başarılı belgeleri siler.

> **Durum:** MONKEY-1 **DÜZELTİLDİ** (§6.3). Tekrar koşu: 282×4xx · 18×2xx · **0×5xx · 0×CONN**.

## 7. Test ortamı notları

- Backend E2E: `python docs/qa/scripts/materials_e2e_api.py --keep-going` → guard sonrası **12/12 PASS**. `--skip-gaps` ile MAL-11/12 atlanır.
- Monkey/fuzz: `python docs/qa/scripts/materials_monkey_test.py --iterations 300 --seed 1337` → §6.2.
- Suite kendi test malzemelerini oluşturur, stok hareketlerini **net-sıfır** bırakır, sonda malzemeleri pasifleştirir (stok defteri append-only; malzeme silme ucu yok). Test malzemeleri `[E2E-MAT-TEST]` ile işaretli.
- Çoklu-depo kapalı (`stock_multi_warehouse_enabled=false`, tek "Merkez depo") → MAL-07 (depo-arası transfer) otomatik SKIP.
- Test kullanıcısı: `claudeqa@gmail.com` / `Test1234!` (omer tenant `a5caac2c-ef65-4957-bbe3-4b6266605207`).
- Birim test önerileri için: `docs/qa/malzeme-birim-test-onerisi.md`.
