# QA Raporu — Malzeme (Materials) — 2026-06-29

## Kapsam

Deploy öncesi, uçtan uca malzeme süreci. Hem commit edilmemiş working-tree geliştirmeleri hem eski yerleşik kod.

**İncelenen modüller / dosyalar:**
- Yeni (untracked): `services/material_usage_guard.py`, `services/partner_usage_guard.py`, `features/materials/MaterialCreateWizard.tsx`, `features/stock/components/WarehouseCreateWizard.tsx`, `app/(dashboard)/dashboard/materials/depolar/yeni/page.tsx`, `components/ui/FullscreenWizardShell.tsx`
- Değişmiş: `schemas/material.py`, `features/materials/MaterialForm.tsx`, `materials/yeni/page.tsx`, `materials/depolar/page.tsx`, `utils/amountInput.ts` (parseDecimalFlexible)
- As-is okunan eski kod: `material_service.py`, `material.py` (Pydantic), `material_repository.py`, guard çağrı yerleri (satış/satınalma/üretim/BOM servisleri)
- KB referansı: `docs/qa/knowledge/materials.md`, `_relations.md`

**Test yöntemi:** Backend `http://localhost:8000` ayakta (docs+health 200). Ancak negatif testler tenant token + X-Tenant-ID gerektirdiğinden, kritik doğrulamalar **şema/validator kodunu yerel Python ile çalıştırarak** (package_type/vat/withholding) + statik kod-okuma ile yapıldı. Tam E2E (`materials_e2e_api.py`) koşulmadı (oturum kurulmadı); bulgular kod-seviyesinde kesindir.

---

## As-is Doğrulama

- ✅ **Pasif/bloklu/discontinue malzeme kapısı her güzergahta bağlı.** `assert_material_usable` çağrı yerleri grep ile doğrulandı: satış sipariş create+update (`sales_order_service.py:399,832`), serbest fatura (`sales_invoice_service.py:1549,1622`), satınalma talep (`purchase_requisition_service.py:145,268`), satınalma sipariş (`purchase_order_service.py:148`), mal kabul (`purchase_receipt_service.py:224`), üretim (`production_service.py:506`), BOM (`bom_service.py:124`). KB §5 GİDEN kontratı **güncel kodla tutuyor** — P1-A çözümü regresyona uğramamış.
- ✅ **SERVICE türü sunucu zorlaması korunuyor.** `material_service.create:192-199` (stock/batch/serial/allow_neg=False, default_warehouse=None) ve `patch:747-752` hâlâ yerinde. KB §3.3 doğrulandı.
- ✅ **Şema üst sınırları (MONKEY-1) korunuyor.** `material.py:26-27,44,260`: `purchase_price/sales_price le=99999999999999.9999`, `lead_time_days le=2_147_483_647`. Diff bunları create+patch'e genişletmiş (önceden eksikti) — iyileştirme.
- ✅ **Şema enum/aralık validatörleri eksiksiz** (material_type, procurement_type, bundle_type, inspection_type, abc/xyz, country_of_origin 2 harf, KDV normalize, branch_scope, temperature/humidity min<=max).
- ✅ **`parseDecimalFlexible` regresyon noktası:** `MaterialForm.tsx` artık `optionalDecimalString` ve stok seviyelerini (`decimalOrFallback`) TR binlik+ondalık güvenli parse ediyor (`1.500,5`→1500.5). Eski `Number(t.replace(',', '.'))` (`1.500` → 1.5 hatası) düzeltilmiş.
- ✅ **Malzeme no üretimi** `next_suggested_material_number` kategori öneki + max+1 (KB §3.4) güncel.
- ⚠️ **Liste API'si bloklu malzemeyi filtrelemiyor** — `material_repository.py:48-56` yalnız bundle_type/procurement_type WHERE'i var; `is_active`/blok yok (KB §6.5 hâlâ geçerli, regresyon değil; filtreleme frontend'e bırakılmış).

---

## Bulgular

### [YÜKSEK] MaterialCreateWizard "Paket Tipi" seçimi kaydı 422 ile komple reddettiriyor
- **Etkilenen:** Malzeme oluşturma (yeni sihirbaz — `materials/yeni`)
- **Açıklama:** Wizard `PACKAGE_TYPES = ['', 'Koli', 'Palet', 'Çuval', 'Bidon']` değerlerini doğrudan `package_type` olarak gönderiyor (`MaterialCreateWizard.tsx:105, :454`). Backend `MaterialCreate.validate_package_type_create` (`material.py:167-176`) değeri `.upper()` yapıp `{KOLI, PALET, VARIL, TORBA, DIGER}` içinde arıyor. Yerel doğrulama:
  - `Koli`→`KOLI` ✅, `Palet`→`PALET` ✅
  - `Çuval`→`ÇUVAL` ✗ **422**, `Bidon`→`BIDON` ✗ **422**
- **Tekrar adımları:** Yeni malzeme sihirbazı → adım 5 "Diğer" → "Paket Tipi" = **Çuval** (veya Bidon) → Kaydet. Tüm 5 adımlık form 422 ile reddedilir; kullanıcı doldurduğu her şeyi kaybeder. Hata mesajı teknik Pydantic detayı.
- **İlişkili risk:** Yok (kontrat değil, kontrat-ihlali değer eşlemesi hatası).
- **Öneri:** Wizard option `value`'larını şema enum'una eşle (`{ value: 'KOLI', label: 'Koli' }`, `'TORBA'/'Çuval'`, `'VARIL'/'Bidon'`, `'DIGER'`). Aynı kalıp eski `MaterialForm.tsx` için de doğrulanmalı (orada eşleme zaten enum koduna yapılıyorsa sorun yok).

### [ORTA] MaterialCreateWizard "Tedarikçi" adımı tamamen sahte (dummy) veriyle çalışıyor
- **Etkilenen:** Malzeme oluşturma + Tedarikçi (material_suppliers) kontratı
- **Açıklama:** Adım 4 `DUMMY_SUPPLIERS = ['Demir Metal A.Ş.', ...]` sabit listesinden seçim yaptırıyor ve varsayılan satır `'Erdemir A.Ş.'` ile dolu (`MaterialCreateWizard.tsx:114, :292-294`). `doSave` payload'ında tedarikçi **hiç gönderilmiyor** — yani seçim hiçbir şeye yaramıyor. Dosya başı yorum (satır 10) bunu "görsel" diye işaret ediyor ama kullanıcıya ekranda "Tedarikçi atamaları ... kalıcı hale gelir" (satır 957) yazıyor; bu yanıltıcı (atama yapılmıyor, kayıt sonrası da otomatik tetiklenmiyor).
- **Tekrar adımları:** Sihirbaz → adım 4 → tedarikçi ekle/seç → Kaydet → malzemeye hiçbir `material_suppliers` satırı yazılmaz.
- **Öneri:** Ya gerçek partner listesini (`is_supplier`) çekip kayıt sonrası `POST /materials/{id}/suppliers` ile bağla, ya da adımı "kayıt sonrası tedarikçi ekleyin" bilgilendirmesine indirip yanıltıcı metni kaldır.

### [DÜŞÜK] MaterialForm.tsx — lead_time_days hâlâ ham `Number()` ile parse ediliyor (parse asimetrisi)
- **Etkilenen:** Malzeme düzenleme/oluşturma (eski form)
- **Açıklama:** Diff stok seviyelerini `decimalOrFallback`'e (parseDecimalFlexible) taşımış ama `lead_time_days` iki yerde de `Number(leadTimeDays)` kalmış (`MaterialForm.tsx:1349, :1395`). TR kullanıcı `1.500` yazarsa `Number('1.500')=1.5` → backend `le=2_147_483_647` int alanına 1.5 gider (Pydantic int coercion'da 422 veya yanlış değer). Tutarsız davranış; tam gün sayısı için kullanıcı genelde binlik girmez, bu yüzden DÜŞÜK.
- **Öneri:** `lead_time_days` için de tutarlı tamsayı parse (`optionalIntString` zaten var; onu kullan).

### [DÜŞÜK] withholding_tax_code katalog dışı değer sunucuda doğrulanmıyor (as-is, DOĞRULANMALI)
- **Etkilenen:** Malzeme oluşturma → tevkifat
- **Açıklama:** Wizard kodları (`601/602/610`) `WITHHOLDING_CODE_CATALOG` ile uyumlu (doğrulandı). Ancak şema `withholding_tax_code`'u yalnız `max_length=10` ile kontrol ediyor; `material_service.create:222` katalog kontrolü yapmadan kaydediyor. Doğrudan API'den geçersiz kod (ör. `"ZZZ"`) sızabilir. Yeni geliştirme bunu kötüleştirmiyor; mevcut (as-is) zayıflık.
- **Öneri:** Şemaya katalog üyeliği validatörü (opsiyonel sıkılaştırma).

---

## Yan-Etki / Regresyon Analizi

Geliştirmelerin dokunduğu yüzey ve diğer zincirlere etkisi:

- **`yeni/page.tsx` artık `MaterialCreateWizard` render ediyor** (eski `MaterialForm mode=create` yerine). Eski `MaterialForm` hâlâ `duzenle/[id]` (düzenleme) yolunda kullanımda — iki ayrı kod yolu. Create yolu artık wizard'ın payload eşlemesine bağımlı; **package_type bulgusu bu geçişin doğrudan sonucu** (eski form bu sorunu yaşamıyorsa create/edit davranış farkı oluşur — DOĞRULANMALI: eski formun package_type value eşlemesi).
- **`material_usage_guard` / `partner_usage_guard` ayrı modüllere ayrılmış** ve tüm tüketici servisler (satış/satınalma/üretim/BOM) import edip çağırıyor. Kontrat zinciri (Zincir A/B/C) bozulmamış; guard satır-kabul katmanında, asimetri R-3 dışında tutarlı.
- **`schemas/material.py` üst sınır eklemeleri** yalnız sınırlandırma; mevcut geçerli değerleri etkilemez, regresyon yok.
- **`depolar/page.tsx`**: inline depo oluşturma formu kaldırılıp `depolar/yeni` (WarehouseCreateWizard) sayfasına link verilmiş. WarehouseCreateWizard backend'e yalnız `code/name/branch_id/address/sort_order` gönderiyor; tür/kapasite/zone/muhasebe alanları **görsel-only** (dosya başı yorumda dürüstçe belirtilmiş) — veri kaybı kullanıcıya net değil ama fonksiyonel regresyon yok (depo create kontratı korunmuş).

**Çapraz-kesen riskler (R-x) durumu:**
- **R-3 (birim çapraz-doğrulama tutarsız):** Hâlâ aynen geçerli. `assert_uom_for_material` yalnız `sales_order_service.py:403,836`'da; satınalma/üretim/BOM çağırmıyor. **Kötüleşme yok ama düzelme de yok.** Ek not: MaterialCreateWizard tek birim (base=stock) gönderiyor, satış/alış birimi set etmiyor → satışta `valid={base}` olur; base ile girilen satır geçer, sorun yaratmaz.
- **R-1 (eşzamanlılık / belge-no unique yok):** Malzeme no için `uq_material_master_number` **var** (KB §2). Yani malzeme no çakışmasında DB ikinci kaydı reddeder (DuplicateRecordError'a düşmese bile IntegrityError). `next_suggested_material_number` max+1 yarışında ikinci create unique kısıt nedeniyle 409/500 alır — veri bozulmaz, ama eşzamanlı toplu içe aktarmada satır reddi olabilir (mevcut yapısal risk, bu geliştirmeyle değişmedi).

---

## KB-DRIFT Notları

- `materials.md` §6.4 "P1-A ÇÖZÜLDÜ" ve §5 guard çağrı satır numaraları **güncel kodla birebir tutuyor** — drift yok.
- KB §1/§8 "Yeni malzeme sihirbazı (`materials/yeni` → `MaterialCreateWizard.tsx`)" diyor; bu artık **doğru** (yeni geliştirme bunu gerçekleştirdi). Önceki durumda `yeni` → `MaterialForm` idi; KB ileriye dönük yazılmış, şimdi koda uydu.
- **Eklenecek (yeni KB maddesi önerisi):** "MaterialCreateWizard option value'ları backend enum'una eşlenmeli; package_type Çuval/Bidon 422 hatası" — §6'ya yeni zayıf nokta olarak.
- `partner_usage_guard.py` artık ayrı modül; KB §5 yalnız `material_usage_guard`'ı anıyor, partner guard'ı `_relations.md` R-11'de geçiyor — tutarlı.

---

## Özet

Çekirdek malzeme zinciri ve guard kontratları sağlam; son geliştirmeler (guard ayrıştırması, şema üst sınırları, parseDecimalFlexible) **regresyon getirmemiş** ve bazı eski açıkları kapatmış.

**Deploy öncesi düzeltilmesi gereken (1 adet):**
1. **[YÜKSEK] MaterialCreateWizard `package_type` 422 hatası** — "Çuval"/"Bidon" seçen kullanıcının malzeme kaydı komple reddedilir. Option value'ları enum koduna (`TORBA/VARIL/...`) eşle. Tek satırlık veri eşleme düzeltmesi; deploy-blocker.

**Deploy sonrası iyileştirme (engel değil):**
2. [ORTA] Wizard tedarikçi adımı sahte/işlevsiz — yanıltıcı; gerçek atama yok.
3. [DÜŞÜK] `MaterialForm.tsx` lead_time_days ham `Number()` parse asimetrisi.
4. [DÜŞÜK] withholding_tax_code sunucu-tarafı katalog doğrulaması yok (as-is).

**Değişmeyen yapısal açıklar (bu turun kapsamı dışı, R-3/R-1):** birim çapraz-doğrulama tutarsızlığı ve dönüşüm tablosunun hiç tüketilmemesi hâlâ açık — kötüleşmedi.
