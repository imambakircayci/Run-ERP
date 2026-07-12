# Satış Süreçleri — QA Test & Analiz Raporu

**Tarih:** 2026-06-22 (gece koşusu)
**Kapsam:** Tüm satış akışları — Teklif · Sipariş · Teslimat · Siparişli Fatura · Serbest Fatura · İade/Credit-Note
**Yöntem:** (1) Backend canlı E2E API suite, (2) 6 paralel derin kod-denetim agent'ı (her ekran için), (3) ön yüz (dev sunucu :3100, `claudeqa` ile giriş) smoke testi.
**Amaç:** Yarın bu rapor üzerinden geliştirme yapılacak. Bulgular önceliklendirilmiş ve dosya:satır bazında verilmiştir.

---

## 0. Yönetici özeti

| Katman | Sonuç |
|---|---|
| Backend E2E (SAT-01..17) | ✅ **17/17 PASS** — backend kontratı sağlam |
| Ön yüz render/donma | ✅ Hiçbir ekranda `Maximum update depth` (sonsuz render) **yok** |
| Ön yüz kod denetimi | ⚠️ **2 Critical, 10 High** + çok sayıda Medium |

**Ana bulgu:** Sorunların neredeyse tamamı **ön yüz katmanında**. İki sistemik (cross-cutting) hata tüm satış ekranlarına yayılmış durumda:

1. **Locale sayı parse hatası** — Türkçe biçimli (`1.500,00`) değerler kaydedilirken `NaN→0` veya yanlış sayıya dönüşüyor. Bu hafta serbest faturada düzeltildi; **sipariş, teslimat, siparişli fatura ve iade ekranlarında hâlâ var.** → Sessiz veri kaybı / yanlış tutarlı belge.
2. **Enter ile istemsiz form gönderimi** — Bir input'ta Enter'a basınca form submit oluyor; teslimat/iade gibi ekranlarda bu **geri alınması iş gerektiren bir belge** (601/603 stok hareketi) kesebiliyor. Serbest faturada düzeltildi; teklif, teslimat, siparişli fatura, iade ekranlarında hâlâ var.

**Önerilen yaklaşım:** İki sistemik hatayı paylaşılan yardımcılarla **tek seferde** çözmek (locale-aware parser + Enter guard'ı tüm satış ekranlarına yaymak), sonra ekran-özel Medium bulgularını ele almak.

---

## 1. Sistemik Hata #1 — Locale sayı parse (binlik `.` ayıracı)

**Belirti:** Kullanıcı `1.500,00` (bin beş yüz) yazıp kaydedince değer **0** olur (≥1000) veya `1.500` → **1.5** olur (sessiz veri kaybı). Ekrandaki "Satır toplam" çoğu yerde doğru görünür çünkü gösterim locale-aware parser kullanır; ama **kaydetme payload'ı** naif parser kullandığı için **gösterim ile kaydedilen değer sessizce sapar**.

**Kök neden:** `Number(raw.replace(',', '.'))` yalnızca ilk virgülü noktaya çevirir, binlik noktayı temizlemez. `Number("1.500,00".replace(',','.'))` = `Number("1.500.00")` = **NaN** → 0.

**Doğru desen (referans):** Teklif ekranı (`SalesQuoteWorkspace`) ve artık serbest fatura, tek bir locale-aware parser kullanır:
```ts
// hasComma && hasDot → binlik noktaları sil, virgül→nokta; sadece virgül → virgül→nokta; vs.
```

### Etkilenen noktalar (düzeltilecek)

| Ekran | Dosya:satır | Alan | Önem |
|---|---|---|---|
| **Sipariş** | `SalesOrderWorkspace.tsx:1526`, `:1567` | Başlık iskontosu "Tutar" (`header_discount_value`) | **CRITICAL (O-1)** |
| **Teslimat** | `SalesDeliveryWorkspace.tsx:155-158, 161-167, 200-205` | Miktar, brüt ağırlık, hacim | **CRITICAL (D-1)** |
| **Siparişli Fatura** | `SalesInvoiceWorkspace.tsx:601-604` (`parseQty`), `:160-163`, `:1979`, `:1985` | Satır miktar + birim fiyat override | **HIGH (I-1)** |
| **İade/Credit-note** | `SalesInvoiceWorkspace.tsx:601-604`, `:160-163` | İade miktar + fiyat | **HIGH (R-1)** |
| Serbest Fatura | `StandaloneSalesInvoiceWorkspace.tsx` | — | ✅ **DÜZELTİLDİ** (`parseNum`→`parseDecimalNullable`) |
| Teklif | `SalesQuoteWorkspace.tsx` | — | ✅ **TEMİZ** (tek locale-aware parser) |

**Güçlü doğrulama:** Sipariş ekranında `totals` memo'su zaten doğru `parseNum`'u kullanıyor, ama save payload (`:1526/:1567`) naif `Number(replace)` kullanıyor — yani **ekran ile kayıt birbirinden sapıyor** (O-1). Aynı kalıp tüm etkilenen ekranlarda.

**Önerilen çözüm:** `salesTotals.ts` (veya yeni `salesNumberParse.ts`) içine **tek bir paylaşılan locale-aware parser** koyup tüm satış ekranlarında naif `Number(x.replace(',','.'))` çağrılarını bununla değiştir. Bonus: pür-binlik (`2.500` → 2.5) belirsizliğini de ele al (girişler `sanitizeDecimalInput` ile zaten `.`→`,` çeviriyor ama paste/format round-trip kaçırabiliyor — bkz S-1).

---

## 2. Sistemik Hata #2 — Enter ile istemsiz form gönderimi

**Belirti:** Herhangi bir text input'ta Enter → `<form onSubmit>` tetiklenir. Teslimat/iade gibi ekranlarda bu, **anında stok hareketli belge keser** (601/603). Form genelde açık miktarlarla otomatik dolduğundan (bkz D-5, R-4) tek Enter ile **tam teslimat / tam iade** oluşabilir.

**Kök neden:** Formda Enter guard'ı yok. Düzeltme deseni serbest faturada uygulandı:
```tsx
onKeyDown={(e) => { const t = e.target as HTMLElement;
  if (e.key==='Enter' && t.tagName!=='TEXTAREA' && t.getAttribute('type')!=='submit') e.preventDefault(); }}
```

### Etkilenen ekranlar

| Ekran | Dosya:satır | Risk | Önem |
|---|---|---|---|
| **Teslimat** | `SalesDeliveryWorkspace.tsx:1365` (`<form>`) | Enter → 601 stok-çıkışlı irsaliye POSTED | **HIGH (D-3)** |
| **İade** | `SalesInvoiceWorkspace.tsx:2914` (credit `<form onSubmit>`) | Enter → credit note draft+post (geri dönülemez finansal belge) | **MEDIUM (R-5)** |
| **Teklif** | `SalesQuoteWorkspace.tsx:1559` (`<form>`, action yok) | Enter → sayfa GET reload → düzenleme kaybı | **HIGH (Q-1)** |
| **Siparişli Fatura** | `SalesInvoiceWorkspace.tsx:2914` numeric input'lar | Enter → fatura POST | **MEDIUM (I-8)** |
| Sipariş | `SalesOrderWorkspace.tsx:2229` | Submit butonu yok → Enter çoğunlukla no-op; yine de `onSubmit preventDefault` eklenmeli | LOW (O-8) |
| Serbest Fatura | — | ✅ **DÜZELTİLDİ** |

---

## 3. Ekran bazlı bulgular (kod-denetim agent'ları)

### 3.1 Teklif (Sales Quote) — Risk: 1 High, 0 Critical
- **Q-1 · High** — `SalesQuoteWorkspace.tsx:1559`: Enter ile form GET reload → kaydedilmemiş düzenleme kaybı. (bkz §2)
- **TEMİZ:** Locale parse (#1), tax-rate select (#2), render-loop, satır-drop — hepsi denetlendi, sorun yok. Teklif ekranı diğerleri için **referans implementasyon**.

### 3.2 Sipariş (Sales Order) — Risk: 1 Critical
- **O-1 · CRITICAL** — `:1526`, `:1567`: Başlık iskontosu "Tutar" ≥1000 → `Number(hdv.replace(',','.'))` = NaN → iskonto sessizce kaybolur; toplam ekrandakiyle uyuşmaz. Fix: `parseNum(hdv)` kullan.
- **O-2 · Medium** — `:154-172`: `parseNum("1.500")` → 1.5 (pür-binlik belirsizliği). Girişler sanitize ediliyor ama paste/round-trip kaçırabilir.
- **O-6 · Medium (UX)** — `confirm` aksiyonunda onay diyaloğu yok; tek mis-click stok rezervasyonu + SAT + üretim emri tetikliyor (geri alınır ama maliyetli).
- **TEMİZ:** Tax-rate select (taxRateSelectValue kullanıyor), render-loop, payload kontratı, satır-drop.
- **UI gözlemi:** Yükte "genel kur bulunamadı" hatası **8× tekrar** ediyor (konsol gürültüsü; başlık + her satır ayrı çağırıyor olabilir). Sonsuz döngü değil.

### 3.3 Teslimat (Delivery) — Risk: 1 Critical, 2 High
- **D-1 · CRITICAL** — `:155-205`: Miktar/ağırlık/hacim locale parse (bkz §1). `1.500` → 1.5 sessiz; `1.250,5 kg` → null (ağırlık kaybolur).
- **D-2 · High** — `:817-830` clamp vs `:2365-2377` input: Açık miktar 6 iken kullanıcı 100 yazabilir; input'ta `max`/uyarı yok; submit'te **sessizce 6'ya clamp** edilir → kullanıcı 100 sevk ettiğini sanır. Fix: cap aşımını görsel uyar / onChange'de clamp.
- **D-3 · High** — `:1365`: Enter → irsaliye POSTED (bkz §2).
- **D-8 · Medium** — `:1245-1261`, `:1197-1212`: Edit modunda depo select aktif ama PATCH `warehouse_id` göndermiyor (şemada da yok) → depo değişikliği sessizce yok sayılır. Fix: ya select'i disable et ya şema+payload'a ekle.
- **D-10 · Medium** — `:1151-1190`: `materialBomPresence` effect kendi state'ini dep'te taşıyor (donmanın bilinen kök-deseni); pratikte `probeIds` filtresiyle güvenli ama kırılgan. Fix: dep'ten çıkar, functional update + ref guard.
- **D-4 · Medium** — `estimated_arrival_at` özet display'inde **yıl yok**; ayrıca backend kolonu `timestamptz` mı doğrulanmalı (farklı TZ kullanıcıda saat kayması riski).
- **D-5 · Medium** — Sipariş seçilince tüm açık miktarlar + default adres otomatik dolar → checklist anında `allOk`; D-3 ile birleşince tek Enter'la tam teslimat.
- **TEMİZ:** `sales_order_line_id` mapping, kısmi-teslimat off-by-one yok, faturalı teslimat edit guard'ı doğru.

### 3.4 Siparişli Fatura (Order-based Invoice) — Risk: 2 High
- **I-1 · High** — `:601-604` (`parseQty`), `:1979/:1985` (fiyat): locale parse (bkz §1).
- **I-3 · High** — `SalesInvoiceCreditDocumentPickerDialog.tsx:368-378` + submit `:2530-2544`: Çoklu-sipariş seçiminde yalnız `partner_id` kilitleniyor; **farklı currency/exchange_rate/warehouse** seçilebiliyor → backend 400 (ham hata). Fix: kilit anahtarını 4'lüye genişlet, alan bazında "eklenemez" nedeni göster.
- **I-4 · Medium** — `:2532-2535`: REQUIRED sipariş `linkedOrders`'a girerse (URL re-hydrate) submit malformed → 400; submit-time invariant (hepsi NOT_USED) yok.
- **I-5 · Medium** — Normal modda düzenlenen birim fiyat, sipariş RETURN'e dönerse uyarısız yok sayılır.
- **I-8 · Medium** — Enter → fatura POST (bkz §2).
- **I-7 · Low** — "e-Fatura gönder" popup aksiyonu `onClose` çağırmıyor → overlay "takılı" hissi (sert donma değil; X/overlay ile kapanır).
- **TEMİZ:** Tax-rate (VAT/ÖTV render-only), e-Fatura/posted/return-coverage readonly guard'ları, render-loop (qty-sync effect sig-ref ile korunmuş).

### 3.5 Serbest Fatura (Standalone Invoice) — bu hafta düzeltildi + kalan
- ✅ **Doğrulanan 4 düzeltme (canlı):** parseNum→locale-aware, VAT/ÖTV `taxRateSelectValue`, Enter guard, partner dropdown genişlik sınırı. Canlı testte birim fiyat 1500 → satır toplam **₺1.500,00** (eski hatada 0); konsol temiz, render-loop yok.
- **S-1 · High** — `:1838` qty blur `formatDecimalInput(x.quantity, 3, 0)`: yüksek hassasiyetli miktar 3 ondalığa yuvarlanır; `0,0001` → `0` → satır `qty>0` filtresinde **düşer**. Fix: maxFractionDigits'i backend hassasiyetine çek veya kayıplı round-trip'i kaldır.
- **S-2 · High** — `:631-637`: Kullanıcı bilinçli temizlediği döviz kurunu, `generalRates` geç gelince effect **geri yazar**. Fix: "dokunuldu" ref'i ile gate'le.
- **S-4 · Medium** — `:1788`: Malzeme metin alanına tekrar yazıp aynı malzemeye eşleşince `applyMaterialDefaults` yeniden çalışır → kullanıcının elle değiştirdiği fiyat/KDV **ezilir**. Fix: yalnız `hit.id !== x.material_id` iken uygula.
- **S-3 · Medium** — `:1699-1712` gösterim malzeme default'una düşüyor ama `buildUpsertPayload` düşmüyor → grid "≈1.500" gösterip 0 kaydedebilir.
- **S-5/S-6 · Medium** — adres-hydrate ref sırası (aynı partner'da effect re-run olmaz → ref yanlış tüketilir); `onDeleteInvoice` çağrı-anı guard'ı yok (yalnız buton görünürlüğü).

### 3.6 İade / Credit-Note — Risk: 2 High
- **R-1 · High** — `SalesInvoiceWorkspace.tsx:601-604`: locale parse (bkz §1).
- **R-2 · High** — `SalesInvoiceWorkspace.tsx` `return_reason` **hiç yakalanmıyor/gönderilmiyor** (grep: 0 eşleşme). Backend kabul ediyor, liste kolonu var, **SAT-17 bunu şart koşuyor** — ama UI'dan oluşturulan her credit note'ta "Neden" sonsuza dek "—". Fix: "İade nedeni" input ekle + iki save path'e `return_reason` koy.
- **R-3 · Medium** — `:2464-2481`: Over-cap yalnız submit'te; `mergeInvoiceSubmitQuantities` sessizce `Math.min(q,open)` clamp eder → over-cap guard pratikte ölü; gerçek aşım yalnız backend 400 ile yakalanır, alan-içi geri bildirim yok.
- **R-4 · Medium** — `:854-859`: Yeni iade her satırı **max returnable** ile ön-doldurur → kullanıcı düzenlemeden Kaydet'e basarsa **tam iade** (603 + cari alacak) oluşur. R-5 (Enter) ile tehlikeli kombinasyon.
- **R-6 · Low** — `:3543+`: Kesirli cap'ler 0 ondalıkla gösteriliyor (`fmt(open,0)`); BOM/bileşen iadesinde 2.5 → "3" görünür → kullanıcı 3 girer, backend 400.
- **TEMİZ:** REQUIRED vs direct path ayrımı (`return_order_id`), payload kontratı, render-loop, cap intersection (stok bütünlüğü deliği yok — sorun UX), posted readonly, `source_invoice_document_no` (SAT-17 belge no kısmı çalışıyor).

---

## 4. Ön yüz smoke testi gözlemleri

- **Giriş formu (dev/preview):** UI login formu preview ortamında hidrasyon zamanlamasıyla submit tetikleyemedi; oturum `fetch` + localStorage enjeksiyonu ile kuruldu. **Not (potansiyel gerçek hata):** form native GET submit'e düştüğünde kimlik bilgileri **URL query string'ine** sızdı (`/login?email=...&password=...`) — login formunda `onSubmit preventDefault` güvencesi gözden geçirilmeli.
- **Render/donma:** Hiçbir satış ekranında `Maximum update depth` görülmedi. Bilinen "popup sonrası donma" şikâyeti agent analizinde **giderilmiş** bulundu (Link `onNavigate → onClose`), yalnız I-7 (e-Fatura aksiyonu popup'ı kapatmıyor) kalıntısı var.
- **Kur hatası gürültüsü:** Sipariş ekranı yükünde "genel kur bulunamadı" **8× tekrar** ediyor (bugünün tarihinde 2026-06-22 kur seed'i yok + çoklu çağrı). İşlevsel kırıcı değil ama verimsiz + konsol kirliliği; bir kez çağırıp paylaş veya tek seferlik cache.

---

## 5. Yarın için önceliklendirilmiş plan

**P0 — Sistemik, tek seferde (en yüksek getiri):**
1. Paylaşılan **locale-aware parser** → O-1, D-1, I-1, R-1, O-2 (sipariş/teslimat/fatura/iade'deki tüm naif `Number(replace)` çağrılarını değiştir).
2. Paylaşılan **Enter-submit guard** → D-3, Q-1, I-8, R-5, O-8.

**P1 — Yüksek etkili ekran-özel:**
3. I-3: Çoklu-sipariş fatura uygunluk kilidini currency/exchange_rate/warehouse'a genişlet.
4. R-2: İade nedeni input'u + payload (SAT-17 sözleşmesi).
5. D-2: Teslimat miktar cap'ini görselleştir/clamp (sessiz clamp kaldır).
6. S-1, S-2, S-4: Serbest fatura kalan High/Medium'ları.

**P2 — Orta:**
7. D-8 (depo PATCH), D-10 (effect dep), I-4/I-5, R-3/R-4/R-6, S-3/S-5/S-6, kur-çağrısı tekrarı, login URL sızıntısı.

**P3 — UX/iyileştirme:**
8. O-6 (confirm onayı), D-4 (varış yıl/TZ), I-7 (popup kapatma).

---

## 5.1 Düzeltme kayıt günlüğü (uygulandı)

Aşağıdaki bulgular düzeltildi. Doğrulama: **`npx tsc --noEmit` temiz** ve **`npm run build` (tam production build) EXIT 0** (131 sayfa üretildi). Runtime UI doğrulaması Docker motoru o an durduğu için kısmi (serbest fatura locale düzeltmesi bu oturumda canlı doğrulandı: birim fiyat 1500 → satır toplam ₺1.500,00).

| ID | Düzeltme | Dosya |
|---|---|---|
| **#1 sistemik** | Ortak `parseSalesDecimal` eklendi | `salesTotals.ts` |
| O-1 | Başlık iskontosu `parseNum(hdv)` | `SalesOrderWorkspace.tsx` |
| D-1 | `parseQty`/`parseOptionalMetric`/`parseOptionalDecimalInput` → `parseSalesDecimal` | `SalesDeliveryWorkspace.tsx` |
| I-1 / R-1 | `parseQty`/`asNumber` → `parseSalesDecimal` | `SalesInvoiceWorkspace.tsx` |
| **#2 sistemik** | Enter-submit guard'ı (textarea/submit hariç) | Teklif, Sipariş, Teslimat, Fatura formları |
| Q-1 / O-8 | `<form>` + `onSubmit preventDefault` + onKeyDown | `SalesQuoteWorkspace.tsx`, `SalesOrderWorkspace.tsx` |
| D-3 / I-8 / R-5 | onKeyDown guard | `SalesDeliveryWorkspace.tsx`, `SalesInvoiceWorkspace.tsx` |
| I-3 | Picker'da çoklu-sipariş kilidi müşteri+para birimi+kur+depo'ya genişletildi, alan-bazlı neden | `SalesInvoiceCreditDocumentPickerDialog.tsx` |
| I-4 | Submit-anı invariant (tümü NOT_USED + aynı 4 anahtar) | `SalesInvoiceWorkspace.tsx` |
| R-2 | "İade nedeni" input'u + iki credit-note payload'ına `return_reason` + hydrate/reset | `SalesInvoiceWorkspace.tsx` |
| D-2 | Miktar over-cap görsel (kırmızı + "maks") + submit'i engelleme (sessiz clamp kaldırıldı) | `SalesDeliveryWorkspace.tsx` |
| D-8 | Edit modunda depo select'i kilitli (PATCH desteklemiyor) | `SalesDeliveryWorkspace.tsx` |
| R-6 | Kesirli miktar/cap gösterimi (`fmtQty`, ≤4 ondalık) | `SalesInvoiceWorkspace.tsx` |
| S-1 | Miktar blur hassasiyeti 3→6 ondalık (sub-0.001 satır düşmesi) | `StandaloneSalesInvoiceWorkspace.tsx` |
| S-2 | Kur "dokunuldu" ref'i — auto-fill bilinçli temizlenen kuru geri yazmaz | `StandaloneSalesInvoiceWorkspace.tsx` |
| S-4 | Malzeme yeniden eşleşince default'lar yalnız malzeme değiştiyse uygulanır | `StandaloneSalesInvoiceWorkspace.tsx` |

**Kalan (düşük öncelik, dokunulmadı):** O-2 (pür-binlik belirsizliği, inherent), O-6 (confirm onay diyaloğu), D-4 (varış yıl/TZ), D-10 (effect dep, guard'lı), I-5/I-7 (Low), R-3/R-4 (cap UX/prefill — tartışmalı), S-3/S-5/S-6, kur-çağrı tekrarı, login URL sızıntısı.

## 6. Test ortamı notları
- Backend E2E: `python docs/qa/scripts/sales_e2e_api.py --keep-going` → 17/17 PASS (bu koşu).
- Dev sunucu UI testi için `ERP-Frontend/.env.local` → `NEXT_PUBLIC_API_URL=` (boş) olmalı; istekler relative `/api` olup next-rewrite ile `127.0.0.1:8000` backend'e proxylenir. (Bu koşuda `http://localhost`'tan boşa çekildi.)
- Test kullanıcısı: `claudeqa@gmail.com` / `Test1234!` (omer tenant, tenant `a5caac2c-ef65-4957-bbe3-4b6266605207`).
</content>
</invoke>
