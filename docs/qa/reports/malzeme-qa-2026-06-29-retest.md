# QA Yeniden Test Raporu — Malzeme (Materials) düzeltmeleri — 2026-06-29 (retest)

## Kapsam

Önceki tur (`docs/qa/reports/malzeme-qa-2026-06-29.md`) 4 bulgu çıkardı; hepsi düzeltildi
denildi. Bu rapor düzeltmeleri **koddan** doğrular ve **yeni regresyon** taraması yapar.

**İncelenen dosyalar:**
- `ERP-Frontend/src/features/materials/MaterialCreateWizard.tsx`
- `ERP-Frontend/src/features/materials/MaterialForm.tsx`
- `ERP-Frontend/src/features/materials/services/materialSupplierApi.ts`
- `ERP-Frontend/src/features/partners/services/partnerApi.ts` (`getSuppliers`)
- `ERP-Frontend/src/utils/amountInput.ts` (`optionalIntString`)
- `ERP-Frontend/src/types/index.ts` (`MaterialSupplierCreatePayload`)
- `ERP-Backend/backend/app/schemas/material.py` (create+patch validatörleri)
- `ERP-Backend/backend/app/schemas/material_supplier.py`
- `ERP-Backend/backend/app/services/material_supplier_service.py`
- `ERP-Backend/backend/app/api/v1/material_suppliers.py`, `materials.py`
- `ERP-Backend/backend/app/core/withholding_codes.py`
- KB: `docs/qa/knowledge/_relations.md`

**Test yöntemi:** Backend ayakta (`/docs` 200, `/openapi.json` 200). Şema validatörleri sistem
Python (pydantic 2.12.5) ile **gerçekten çalıştırıldı** — `MaterialCreate.model_validate(...)`
ile package_type / withholding / lead_time senaryoları koşuldu. Frontend statik kod-okuma ile
doğrulandı. Tam oturumlu E2E koşulmadı; bulgular kod + validator-çalıştırma seviyesinde kesindir.

---

## Düzeltme Doğrulamaları

### 1. package_type 422 (önceki YÜKSEK) — ✅ DOĞRULANDI
- Wizard artık `PACKAGE_TYPES`'ı `{value: enum, label: tr}` olarak tutuyor; değerler kanonik
  `'' / KOLI / PALET / VARIL / TORBA / DIGER` (`MaterialCreateWizard.tsx:111-118`). Select
  `p.value` gönderiyor (`:1033-1038`), payload `package_type: packageType || null` (`:481`).
- Backend enum'u `{KOLI, PALET, VARIL, TORBA, DIGER}` (`material.py:173`, create) ve aynısı
  patch'te (`material.py:377`). Eşleşme tam.
- **Çalıştırılan validator sonuçları (gerçek):**
  - `TORBA` ✅, `VARIL` ✅, `KOLI` ✅ → kabul
  - ham TR `Çuval` ✗ 422, `Bidon` ✗ 422 → eski bug doğru biçimde hâlâ reddediliyor; wizard
    artık bu ham etiketleri **göndermiyor** (enum kodu gönderiyor), dolayısıyla 422 kalktı.
  - `None` ✅ kabul; `''` (boş string) → 422. Wizard boşu `null`'a çeviriyor (`|| null`),
    bu yüzden boş seçim 422 vermez. **Risk yok.**
- Eski `MaterialForm.tsx` zaten enum kodu eşlemesi kullanıyor (`extendedCreate/extendedPatch`
  üzerinden); create/edit davranış farkı yok.

### 2. Tedarikçi gerçek entegrasyonu (önceki ORTA) — ✅ DOĞRULANDI
- `DUMMY_SUPPLIERS` kaldırılmış; gerçek `getSuppliers()` `Promise.all` içinde yükleniyor
  (`MaterialCreateWizard.tsx:335-341`). Destructuring sırası `[u, g, b, w, sup]` ↔ çağrı sırası
  `listUnitsOfMeasure, listMaterialGroups, listBranches, listWarehouses(false), getSuppliers`
  ile **birebir hizalı** — kayma yok (`:335-348`).
- Aktif filtre: `sup.filter((x) => x.status === 'ACTIVE')` (`:348`). `getSuppliers` zaten
  `is_supplier` rolüne göre filtreliyor (`partnerApi.ts:79-82`). Yani UI = is_supplier + ACTIVE.
- **Kayıt akışı (`doSave`, `:492-510`):** önce `createMaterial(payload)`, sonra her tedarikçi
  için `createMaterialSupplier(created.id, {partner_id, is_preferred})`. Atama hatası
  `try/catch` ile yutuluyor, `failedSuppliers`'a ekleniyor; malzeme kaydı **geri alınmıyor**,
  yalnızca uyarı gösteriliyor (`:505-510`). İstenen mantık doğru: malzeme oluştu sayılır,
  başarısız atamalar uyarı.
- **Birincil (is_preferred) tutarlılığı:** `setPrimarySupplier` tek satırı primary yapar,
  diğerlerini false'a çeker (`:407-409`); `removeSupplier` primary'yi silince ilk kalanı primary
  yapar (`:399-405`); ilk eklenende `primary: s.length === 0` (`:396`). Tek-birincil garantisi
  client tarafında tutarlı.
- **Mükerrer koruması:** UI hem seçim listesini filtreliyor (`:951-952`) hem `addSupplier`
  aynı partnerId'yi tekrar eklemiyor (`:393-397`). Backend `MaterialSupplierService.create`
  `get_pair` ile çift kayıtta `DuplicateRecordError` atıyor (`material_supplier_service.py:38-39`).
  Çift katman var.
- **Şema uyumu:** `MaterialSupplierCreatePayload.partner_id: string` (`types/index.ts:1062`) ↔
  `MaterialSupplierCreate.partner_id: uuid.UUID` (`material_supplier.py:9`); `is_preferred: bool`
  uyumlu. Endpoint `POST /api/v1/materials/{id}/suppliers` (`material_suppliers.py:33`) ↔
  frontend yolu (`materialSupplierApi.ts:16`) eşleşiyor.
- Backend ayrıca partner rol kontrolü yapıyor: `is_supplier` değilse 400
  (`material_supplier_service.py:36-37`) — UI zaten yalnız tedarikçi sunduğu için tutarlı.

### 3. lead_time_days parse (önceki DÜŞÜK) — ✅ DOĞRULANDI (MaterialForm)
- `MaterialForm.tsx` her iki yolda da artık `optionalIntString` kullanıyor:
  create `:1352` (`lead_time_days: optionalIntString(leadTimeDays)`),
  patch `:1398` (`... ? null : optionalIntString(leadTimeDays) ?? null`).
  Ham `Number(leadTimeDays)` kalmamış (grep ile doğrulandı — eşleşme yok).
- `optionalIntString` `parseInt(t, 10)` kullanıyor (`amountInput.ts:178-183`) → daima tamsayı.
- **Çalıştırılan validator:** `lead_time_days=30` ✅, `lead_time_days=1.5` (float) → 422
  (int alan). `parseInt` float üretmediği için MaterialForm güvenli.

### 4. withholding_tax_code doğrulaması (önceki DÜŞÜK) — ✅ DOĞRULANDI
- `material.py` create (`:179-189`) ve patch (`:383-393`) validatörleri kodu
  `WITHHOLDING_CODE_BY_CODE` kataloğuna göre doğruluyor; boş string → `None`.
- **Çalıştırılan validator:** `601` ✅, `610` ✅, `''` → None ✅, `ZZZ` → 422 (katalogda yok).
- Wizard sunduğu kodlar `601/602/610` (`MaterialCreateWizard.tsx:103-108`); katalogda
  601/602/610 mevcut (`withholding_codes.py:14,15,23`). **Sunulan set katalog alt kümesi →
  yanlış pozitif 422 riski yok.**

---

## Yan-Etki / Regresyon Analizi

- **`_relations.md` kontratları korunuyor:**
  - **Cari → Malzeme (tedarikçi bağı):** Yeni eklenen `createMaterialSupplier` akışı
    `material_suppliers` tablosuna yazıyor; backend rol (`is_supplier`) + çift kayıt kontrolü
    yapıyor. Bu yeni bir yazma yolu; mevcut satış/satınalma kontratlarına dokunmuyor.
  - **R-3 (birim çapraz-doğrulama):** Wizard hâlâ tek birim (base=stock) gönderiyor;
    purchase/sales unit set etmiyor. Önceki turdaki durum aynen geçerli — **kötüleşme yok**.
  - **R-11 (cari blok/status asimetrisi):** Değişmedi. `createMaterialSupplier` partner'da yalnız
    `is_supplier` rolünü kontrol ediyor (`material_supplier_service.py:36`), `status`/blok'a
    bakmıyor — ancak bu **as-is** davranış (R-11 ile tutarlı), bu geliştirme tarafından
    getirilmedi. Yine de aşağıda DÜŞÜK bulgu olarak not edildi.
- **422 yüzeyi:** `create_material` gövde validasyonu FastAPI bağımlılığında çalışır → geçersiz
  package_type/withholding **temiz 422** verir, 500 değil (`materials.py:201-213`).
- **`getSuppliers` Promise.all eklemesi:** destructuring kayması yok (yukarıda doğrulandı).
  Hata durumunda tüm referans yükleme `catch` ile yutuluyor (`:351-353`) — form yine çalışır,
  tedarikçi listesi boş kalır (UI "Tedarikçi rolünde cari yok" gösterir, `:949`).

---

## Yeni Bulgular

### [DÜŞÜK] Wizard lead_time_days hâlâ ondalık-duyarlı `num()` ile parse ediliyor
- **Etkilenen:** Malzeme oluşturma (wizard)
- **Açıklama:** `MaterialCreateWizard.tsx:469` → `lead_time_days: leadTime.trim() === '' ? null : num(leadTime)`.
  `num()` `parseDecimalFlexible` kullanıyor (`:242-245`); kullanıcı "1,5" yazarsa 1.5 döner →
  backend int alanı 422 verir (validator çalıştırmasıyla doğrulandı: float → 422). MaterialForm
  bu alanda `optionalIntString` (parseInt) kullanırken wizard `num` kullanıyor → **parse
  asimetrisi**. Tedarik süresi tam gün olduğundan kullanıcı genelde ondalık girmez; DÜŞÜK.
  Not: aynı `num()` `units_per_package`/`shelf_life_days` (int alanlar) için de kullanılıyor
  (`:482, :487`) — aynı teorik risk.
- **Öneri:** Wizard'da int alanlar için `parseInt`/`optionalIntString` benzeri tamsayı parse kullan.

### [DÜŞÜK] material_suppliers: birden fazla `is_preferred=true` backend'de engellenmiyor (as-is)
- **Etkilenen:** Cari → Malzeme tedarikçi bağı
- **Açıklama:** `MaterialSupplierService.create` is_preferred için tek-birincil zorlaması yapmıyor
  (`material_supplier_service.py:41-52`); önceki birincili false'a çekmiyor. Wizard tek seferlik
  kayıtta client tarafında tek-birincil garanti ediyor, ama düzenleme ekranından ya da doğrudan
  API'den iki preferred kayıt yazılabilir. Bu **as-is** zayıflık; bu geliştirme kötüleştirmedi.
- **Öneri:** Servise "yeni preferred eklenince/patch'lenince eski preferred'ı düşür" mantığı
  (opsiyonel sıkılaştırma).

---

## KB-DRIFT Notları

- Önceki raporun §6 önerisi ("package_type Çuval/Bidon 422") artık **çözüldü** — `materials.md`
  zayıf-nokta listesinden çıkarılabilir; yerine "wizard option value'ları enum'a eşlenmiş
  (KOLI/PALET/VARIL/TORBA/DIGER)" olumlu notu eklenebilir.
- Önceki rapordaki "[ORTA] tedarikçi adımı sahte" bulgusu **çözüldü** (gerçek `getSuppliers` +
  `createMaterialSupplier`). KB'de güncellenmeli.
- `_relations.md` R-3 / R-11 hâlâ geçerli — drift yok.

---

## Özet

Önceki turun 4 bulgusu da **koddan doğrulandı ve düzeltilmiş**:
1. package_type 422 → ✅ enum kodu eşlemesi (validator çalıştırmasıyla teyitli)
2. Tedarikçi gerçek entegrasyonu → ✅ getSuppliers + createMaterialSupplier; mantık (uyarı-değil-rollback,
   tek-birincil, mükerrer koruması, şema uyumu) doğru
3. lead_time_days (MaterialForm) → ✅ optionalIntString (parseInt)
4. withholding katalog doğrulaması → ✅ create+patch, sunulan kodlar katalog alt kümesi

**Yeni regresyon yok.** Yeni bulgular yalnız 2 DÜŞÜK kozmetik/edge madde (wizard'da lead_time/int
alanların ondalık-duyarlı parse'ı; material_suppliers çoklu-preferred as-is) — ikisi de
deploy-blocker değil.

**Sonuç: DEPLOY EDİLEBİLİR.** Önceki YÜKSEK/ORTA bulgular kapanmış; kalan 2 DÜŞÜK madde
deploy sonrası iyileştirme olarak ele alınabilir.
