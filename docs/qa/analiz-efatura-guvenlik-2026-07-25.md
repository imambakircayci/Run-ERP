# Gece QA & Revizyon Analizi — E-Fatura Vergi Zinciri + Güvenlik Sertleştirme

> Tarih: 2026-07-25 (gece) · Kapsam: deploy öncesi derin QA · Odak: güvenlik + e-Fatura/satış ilişkili süreçler
> Yöntem: backend unit + integration (gerçek DB), migration doğrulama, güvenlik script'leri, 2 paralel derin-inceleme ajanı,
> canlı API testi, satış E2E script'i, tam rebuild + canlı doğrulama.

---

## 1. Özet (TL;DR)

- **Backend e-Fatura motoru** (GİB'e giden yasal UBL belgesini üreten katman) **doğru ve iyi test edilmiş**: KDV + ÖTV + KDV tevkifatı + iade (IADE) + döviz + şubeden gönderen zinciri. 276 unit + integration testi yeşil (gerçek Python 3.14 container'ında), gerçek DB'ye karşı vergi zinciri uzlaşıyor.
- **Güvenlik sertleştirmesi** (JWT tv/jti/rotation, DATA_ENCRYPTION_KEY ayrımı, progresif login kilidi, CSP, H3) **deploy'a hazır ve geriye tam uyumlu**: mevcut oturumlar re-login gerektirmiyor, mevcut şifreli sırlar deploy'da çözülmeye devam ediyor.
- **Migration'lar temiz**: tek düz zincir, tek head (`20260725_04`), kolonlar modellerle birebir, idempotent (`ADD COLUMN IF NOT EXISTS`). Rebuild sonrası tüm tenant şemalarına sorunsuz uygulandı.
- **Düzeltilen 1 deploy-blocker + 1 orta bulgu** (aşağıda). Kalan bulgular çoğunlukla **önyüz gösterim boşlukları** ve **doğrulanacak** kalemler; yasal belge doğru olduğu için deploy-blocker değiller.

---

## 2. Yapılan Testler

| Alan | Yöntem | Sonuç |
|------|--------|-------|
| Backend unit (tam suite) | pytest, yeni container (Py 3.14) | **276 geçti** (271 mevcut + 5 yeni) |
| Backend unit (yerel) | pytest, Py 3.11 | 276 geçti |
| E-Fatura vergi zinciri (integration) | gerçek DB, throwaway şema, ÖTV+tevkifat snapshot + UBL | **geçti** |
| Migration doğrulama | `alembic heads/history/current` + kolon kontrolü | tek head, kolonlar birebir, tüm tenant'lara uygulandı |
| Güvenlik M4 (reencrypt) | `reencrypt_secrets --dry-run`, gerçek DB | **2 kayıt çözüldü, 0 atlandı** (hiçbir sır erişilemez olmuyor) |
| Malzeme ÖTV validasyonu | canlı API (nginx :8080), yeni backend | A)422 B)200 C)200 D)422 — **beklenen** |
| Satış E2E script | `sales_e2e_api.py` canlı | SAT-01 harness stok tohumlama sınırı (ürün bug'ı değil) |
| Frontend tip güvenliği | `tsc --noEmit` | **temiz (0 hata)** |
| Frontend salesTotals birim testi | vitest | 7/7 geçti (3 mevcut + 4 tevkifat) |
| Frontend canlı doğrulama | rebuild + browser (yeni frontend container) | Malzeme sihirbazı "Vergi & Muhasebe" adımında **"ÖTV Vergi Türü Kodu (GİB)" alanı 7 kodla render oluyor** ✓ |
| Derin inceleme | 2 paralel ajan (frontend + qa-agent) | rapor edildi (§4) |

---

## 3. Uygulanan Düzeltmeler (commit kullanıcıya bırakıldı)

### 3.1 [DEPLOY-BLOCKER] ÖTV oranı var + kod yok → "gönderilemez fatura" tuzağı — DÜZELTİLDİ
**Sorun:** Malzeme kartında ÖTV **oranı** girilebiliyordu ama ÖTV **vergi türü kodu** alanı **hiç yoktu** (ne `MaterialForm` ne `MaterialCreateWizard` `special_consumption_tax_code` gönderiyordu). Sonuç: ÖTV oranlı bir malzemeyle üretilen satış faturası POST oluyor (finans fişi doğru), ama e-Fatura üretiminde kod eksikliği 400 veriyor. POSTED fatura düzeltilemediği için fatura **kalıcı olarak gönderilemez** hale geliyordu.

**Düzeltme (uçtan uca):**
- **Backend validasyon** — `schemas/material.py`: `validate_otv_rate_requires_code_create` model_validator eklendi (`special_consumption_tax_rate > 0` ⇒ `special_consumption_tax_code` zorunlu). Canlı API'de doğrulandı (422).
- **Önyüz alanı** — `MaterialForm.tsx` + `MaterialCreateWizard.tsx`: "ÖTV Vergi Türü Kodu (GİB)" select'i eklendi (7 GİB kodu), payload'a `special_consumption_tax_code` bağlandı, düzenlemede yükleniyor, ÖTV oranı>0 iken kod boşsa uyarı gösteriliyor.
- **Paylaşılan sabit** — `features/materials/otvCodes.ts` (backend `app/core/otv_codes.py` ile birebir).
- **Tipler** — `types/index.ts` Material response/create/patch tiplerine alan eklendi.
- **Testler** — `test_material_bundle_schema.py`: 4 yeni test (oran+kodsuz→hata, oran+kod→ok, oran0+kodsuz→ok, geçersiz kod→hata).

### 3.3 [YÜKSEK] Tevkifat önyüz toplam/ödenecek tutarda yoktu (H1) — DÜZELTİLDİ (2. tur)
**Sorun:** `salesTotals.ts` tevkifatı hesaplamıyordu; tevkifatlı malzemeli faturada ekran "Genel Toplam" = KDV-dahil toplamı gösteriyor, gerçek **ödenecek tutar** (tevkif edilen KDV kadar düşük) hiç görünmüyordu → tahsilatta fazla-tahsilat riski.
**Düzeltme (uçtan uca):**
- `salesTotals.ts`: `LineMoneyInput.withholdingRatio` (kesir); `computeOrderMoneyTotals` → `withheldTotal` + `payable`; `computeTaxBreakdown` → `withholdingTotal`. Backend `ebelge_ubl` ile aynı mantık (tevkif = KDV × oran; ödenecek = KDV-dahil − tevkif).
- Paylaşılan hook `useWithholdingRatioMap.ts` (tevkifat kodu → `rate_numerator/10`).
- 4 workspace (Standalone/Invoice/Order/Quote): satırın **malzemesinden** tevkifat kodu çözülüp orana çevrilir; dip toplam + footer'da "Tevkifat" ve "Ödenecek Tutar" gösterilir. İade faturasında (CREDIT_NOTE/IADE) tevkifat uygulanmaz (backend ile tutarlı).
- Testler: `salesTotals.taxBreakdown.test.ts` +4 (624=2/10→400; ÖTV+601=4/10→88; tevkifatsız payable==grandIncVat). vitest 7/7 geçti, tsc temiz.
- **Canlı doğrulama (rebuild + browser):** kod 601 (4/10) malzemeli serbest fatura → ekran: Brüt ₺10.000, KDV %20 ₺2.000, **KDV Dahil Toplam ₺12.000, Tevkifat −₺800, ÖDENECEK TUTAR ₺11.200** (footer aynı). Beklenenle birebir; iade modunda tevkifat gösterilmiyor.
- **Kalan:** satır-bazlı kuruş yuvarlama paritesi (M1) ayrı iş olarak duruyor — tevkifat toplamı da aynı (yuvarlamasız) frontend yaklaşımıyla birikir; yasal belge backend'de doğru.

### 3.2 [MEDIUM] Dövizli faturada kur yoksa GİB reddi — DÜZELTİLDİ
**Sorun:** `currency != TRY` ama `exchange_rate` NULL ise UBL'de `PricingExchangeRate` bloğu hiç yazılmıyor; belge yabancı para tutarlarıyla ama kursuz gidip GİB'de reddediliyordu (sessiz başarısızlık).
**Düzeltme:** `ebelge_sales_service.sales_to_ubl` — TL dışı belgede kur yoksa erken **400** ("Dövizli fatura için döviz kuru zorunlu…"). Kursuz belge GİB'e hiç gitmiyor. Test: `test_einvoice_ubl_comprehensive.py::test_s7b_doviz_kursuz_hata`.

---

## 4. Düzeltilmeyen Bulgular (öncelikli takip listesi)

> Bunlar ya **önyüz gösterim boşlukları** (yasal belge backend'de doğru üretiliyor), ya **GİB kılavuzu ile doğrulanması gereken** kalemler, ya da **düşük** öncelikli. Deploy-blocker değiller.

### ORTA — doğrulanmalı / hızlı
2. **İade BillingReference iç `document_no` kullanıyor** (`load_return_ref`). GİB IADE faturasında referans, orijinal e-faturanın GİB numarası/ETTN'i olabilir. Kaynak fatura e-Belge gönderildiyse (`e_invoice_uuid`) onu referanslamak gerekebilir. **GİB kılavuzu ile DOĞRULANMALI** (tahminle değiştirilmedi).
3. **Satır bazlı yuvarlama paritesi (M1).** Backend her satırı ROUND_HALF_UP 2 ondalık quantize edip topluyor; önyüz ham float toplayıp yalnız gösterimde yuvarlıyor. Önizleme ile basılan belge kuruş sapabiliyor (ör. 3×33,33 → önyüz 119,99 vs belge 120,00). Yasal belge doğru. **Not:** Backend iskontoyu birim fiyata gömüp yeniden açtığı için tam parite yalnız `round()` eklemekle gelmez — iskonto modelinin de hizalanması gerekir (hizalama işi, tek satır fix değil).

### DÜŞÜK
4. **Satır ÖTV oranı override edge'i.** Serbest faturada kullanıcı, ÖTV kodu olmayan bir malzemenin satırına elle ÖTV oranı yazarsa snapshot kodu None kalır → aynı tuzak (nadir). Malzeme validasyonu ana yolu kapattı; bu edge için POST anında erken-red düşünülebilir (ama domestic ÖTV postingini etkiler — dikkatli tasarım).
5. **Varsayılan şube yoksa gönderen adres/vergi dairesi boş.** `get_default_branch` None ise supplier yalnız ünvan+VKN taşır. Send öncesi supplier tamlık kontrolü önerilir.
6. **Yeni 3 kolon `tenant_schema_sync_service` drift-listesinde yok.** Alembic `upgrade heads` deploy'da çalıştığı için tüm şemalar kolonu alır (sync yalnız ikincil ağ). Alembic çalışmazsa `special_consumption_tax_code` sorgusu 500 verir — sync listesine eklenmesi güvenlik ağı olur.
7. **Güvenlik LOW'ları:** (a) geçiş dönemi `tv`'siz eski token'lar token_version iptalinden muaf (pencere dar); (b) 10 hatada kalıcı kilit admin müdahalesi gerektirir (kabul edilebilir); (c) paylaşımlı NAT arkasında IP 10/dk limiti erken takılabilir (DOĞRULANMALI).

---

## 5. Güvenlik Değerlendirmesi (ALAN 2)

**Deploy'a hazır.** Tüm değişiklikler geriye tam uyumlu:
- **JWT `tv` claim:** eski token'larda yok → kontrol atlanır → deploy'da zorunlu re-login yok.
- **DATA_ENCRYPTION_KEY (M4):** `MultiFernet([DATA, JWT-fallback])` — eski JWT-şifreli sırlar çözülmeye devam. `reencrypt_secrets --dry-run` gerçek veride **0 atlanan**. Reencrypt yalnız JWT_SECRET_KEY rotasyonundan önce gerekli (deploy için değil).
- **Deploy ön koşulları** (sunucu `.env`): `DATA_ENCRYPTION_KEY` (taze üret), `COOKIE_SECURE=true`, `ALLOWED_ORIGINS` gerçek domain, `.backup.env`. Bkz. `docs/guvenlik/push-oncesi-kontrol-listesi.md` §E/F.

---

## 6. Güncellenen Dokümanlar (QA bilgi tabanı)

- `docs/qa/knowledge/sales.md` — tevkifat notu güncellendi (artık e-Fatura UBL zincirinde tevkifat/TEVKIFAT/WithholdingTaxTotal; önyüz toplamda boşluk H1).
- `docs/qa/knowledge/materials.md` — `special_consumption_tax_code` kolonu + "oran⇒kod" kuralı + ÖTV kod kataloğu (`otv_codes.py`).
- `docs/qa/knowledge/auth-security.md` — 3.2b/3.2c: JWT sertleştirme (tv/jti/rotation/cookie), DATA_ENCRYPTION_KEY (M4), progresif login kilidi + signup throttle.

---

## 7. Notlar

- Canlı doğrulamada QA tenant'ında (`claudeqa`) 2 test malzemesi (`QA-OTV-*`) oluştu; materials'ta DELETE ucu olmadığı için bırakıldı (QA tenant'ı, zararsız).
- `tests/integration/test_sales_flows_e2e_api.py` container'da `parents[4]` ile toplanamaz — bu **bug değil**: host layout'unda `parents[4]=Run-ERP` doğru; test host'ta canlı API'ye karşı çalışacak şekilde tasarlı. Ayrıca E2E harness'i test malzemesine stok tohumlamıyor (SAT-01 "yetersiz stok"); bu da ürün bug'ı değil, harness sınırı.
