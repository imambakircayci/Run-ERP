# RUN ERP — Entegrasyon / Senaryo test raporu

**Son güncelleme:** 2026-04-18  
**Önceki referans tarihi:** 2026-04-16  
**Kapsam:** Cari, malzeme, paket, mal kabul (**direct-post** + UI), stok, depo, **şube (branch_id) kapsamı**, muhasebe kasa/banka/fiş; backend birim testleri, frontend doğrulama, Docker. Ayrıca **malzeme oluşturma UI** (zorunlu alanlar, numara üretimi, marka) senaryoları.

---

## Özet (2026-04-18 çalıştırma)

| Alan | Sonuç |
|------|--------|
| Backend birim testleri (`python -m pytest tests -q`) | **60 passed** (~10–55 s, ortam: yerel Python) |
| Toplanan test sayısı (`pytest --collect-only`) | **60** |
| Şube şeması + fiş kasa/banka hizası | `test_branch_scope_and_finance.py` — **14** senaryo (envanterde) |
| Dinamik paket + mal kabul / stok kuralları | `test_dynamic_bundle_procurement.py` — dinamik paket reddi + **`create_and_post` sıra testi** |
| Mal kabul API | `POST /api/v1/purchase-receipts/direct-post` — taslak + post tek istek; yetki: **CREATE + POST** (`require_all_permissions`) |
| Frontend | `MalKabulScreen.tsx` + `procurementApi.ts` hedefli ESLint **temiz**; `npx tsc --noEmit` **temiz** |
| Tam E2E (tarayıcı + gerçek tenant DB) | Bu raporda otomatik çalıştırılmadı; **S15 / S26** manuel senaryoları güncel UI ve API ile uyumlu; Playwright önerisi geçerli |

**Önceki rapora göre fark:** Mal kabul **doğrudan stoka işleme** akışı, yeni backend endpoint’i, `PurchaseReceiptService.create_and_post` birim testi (+1 test → **60**). Eski taslak + ayrı post ekranı yedeği: `MalKabulScreen.snapshot.tsx` (referans / regresyon karşılaştırması).

---

## Şube (branch) mimarisi — süreç özeti

| Katman | Davranış |
|--------|----------|
| **Master** | `branches`: `is_default`, `sort_order`, açıklama; tenant’ta **Merkez** varsayılan şube. CRUD + `PATCH` güncelleme. Menü: muhasebe → **Şube yönetimi** (`dashboard-accounting-branches`). |
| **Cari** | `partners.all_branches` + `partner_branches` ilişki tablosu. API: `all_branches`, `branch_ids`. `all_branches=true` iken `branch_ids` gönderilmemeli (şema reddeder). |
| **Malzeme / paket** | `material_master.all_branches` + `material_branches`. Aynı kural; stokta depo şubesine göre **malzeme şube kapsamı** kontrolü. |
| **Depo** | `warehouses.branch_id` zorunlu; oluşturma/güncellemede şube doğrulanır. UI: depo formu + liste şube filtresi. |
| **Mal kabul** | Önce **şube**, sonra o şubeye bağlı **depolar**; `warehouse_id` ile uyum. Yeni giriş: UI **Stoka işle** → onay → `POST .../purchase-receipts/direct-post` (tek transaction’da taslak + 101 + MAP). Eski **taslak** belgeler geçmişte **Post et** ile tamamlanabilir. |
| **Kasa / banka** | `cash_journals.branch_id`, `bank_accounts.branch_id` zorunlu; tanım ekranlarında şube seçimi. |
| **Fiş (KOBİ)** | `VoucherEntryHeader.branch_id`; kasa ve GL banka satırları header şubesi ile **aynı** olmalı (`_assert_cash_bank_branch`). UI: şube seçilince kasa/banka listeleri filtrelenir. |

**Ayrım:** Banka hesabındaki **şube adı** (`branch_name`, fiziksel şube) ile ERP **şube master** (`branch_id`) farklı kavramlardır.

---

## Yapılan kod / test referansları (şube)

- **Backend şema:** `MaterialCreate` / `MaterialPatch`, `PartnerCreate`, `WarehouseCreate`, `BankAccountCreate`, `CashJournalCreate`, `BranchCreate`.
- **Backend servis:** `VoucherEntryService._assert_cash_bank_branch`, `create_draft` şube + kasa/banka hizası.
- **Frontend:** `BranchScopeFields`, `PartnerCariForm` (Şube kapsamı sekmesi), `MaterialForm` / `PackageMaterialWizard`, `depolar` sayfası, `MalKabulScreen`, `FisGirisForm`, kasa/banka tanım sayfaları, `accountingSetupApi` / `fiLedgerApi`.

---

## Malzeme kartı — ek notlar (ürün geliştirmeleri)

Aşağıdakiler manuel doğrulama ve regresyon için rapora eklendi (otomatik pytest kapsamında olmayabilir):

- **Malzeme numarası:** Oluşturma akışında numara, ihtiyaç anında (kayıt öncesi) üretilebilir; sıra mantığı backend `GET /materials/next-number` ve servis kuralları ile uyumlu olmalı.
- **Marka (`brand`):** API ve tenant şemasında alan; formlarda genel veriler bölümünde.
- **UI:** Malzeme formu adım/stepper düzeni; özet paneli kaldırılabilir (ürün kararı).

---

## Docker güncelleme komutları

**Tek yığın (Run-ERP kökü):**

```bash
cd Run-ERP
docker compose pull
docker compose build --pull
docker compose up -d
```

Backend yalnızca:

```bash
cd Run-ERP/ERP-Backend
docker compose pull
docker compose build --pull
docker compose up -d --build
```

Birim testler:

```bash
cd Run-ERP/ERP-Backend/backend
python -m pytest tests -q
# veya Docker:
cd Run-ERP/ERP-Backend
docker compose --profile test run --rm test
```

Frontend:

```bash
cd Run-ERP/ERP-Frontend
docker compose build --pull
docker compose up -d --build
```

---

## Test senaryoları ve akışlar (manuel / E2E rehberi)

Önceki senaryolar **S1–S10** geçerlidir. **S11–S21** şube odaklıdır; yetki ve lisans katalog anahtarları gerekir.

### S11 — Şube yönetimi (master)

1. **Muhasebe** → **Şube yönetimi** (`/dashboard/accounting/subeler`).  
2. Yeni şube oluştur; **Merkez** (`is_default`) tekil kalsın.  
3. Pasifleştirme / sıralama / güncelleme.  
4. **Beklenen:** Listede kod, ad, Merkez etiketi; API `GET/PATCH` branch uçları.

### S12 — Cari şube kapsamı

1. **Cari** → yeni veya düzenle → **Şube kapsamı** sekmesi.  
2. Varsayılan: **Merkez** seçili (oluşturma).  
3. Çoklu şube seç veya **Tüm şubeler**.  
4. **Beklenen:** `all_branches=true` iken ayrı `branch_ids` gönderilmez; kayıt sonrası API yanıtında `branch_ids` / `all_branches` tutarlı.

### S13 — Malzeme / paket şube kapsamı

1. **Malzeme** formunda üstte şube kapsamı; paket sihirbazında aynı model.  
2. **Tüm şubeler** veya seçili şubeler.  
3. **Beklenen:** Mal kabul / stok, malzemenin **kapsam dışı** şube deposunda reddedilir (backend stok doğrulaması).

### S14 — Depo + şube

1. **Depolar** → yeni depo: **şube zorunlu**.  
2. Listede **Şubeye göre filtre**.  
3. **Beklenen:** `POST /warehouses` `branch_id` olmadan 422; merkez depo kartında şube kodu görünür.

### S15 — Mal kabul: şube → depo → stoka işle

1. **Mal kabul** (`/dashboard/materials/mal-kabul` veya `/dashboard/procurement/mal-kabul`): sticky üst çubukta **Serbest giriş** / **SAS bağlantılı** modu.  
2. **Belge bilgileri** (tedarikçi opsiyonel, tarih, PB, ref. no) ve **Şube & giriş deposu** (önce şube; depo listesi şubeye göre filtrelenir). Çoklu depo kapalıyken depo seçimi salt okunur olsa da şube filtresi geçerlidir.  
3. **Satırlar:** malzeme, birim, miktar, net birim fiyat, KDV %, ÖTV %; **SAS (ops.)** sütunu her iki modda görünür (serbestte isteğe bağlı sipariş satırı UUID; SAS modunda zorunlu pratikte operasyonel kontrol backend’de).  
4. **Stoka işle:** doğrulama geçerliyse `ConfirmDialog` (geri alınamaz uyarısı) → `POST /api/v1/purchase-receipts/direct-post`. **Beklenen:** Yanıtta `status: posted`; stok 101 ve MAP güncellenir; başarı mesajı ve form sıfırlanır.  
5. **Yetki:** Doğrudan post için hem `PROCUREMENT_RECEIPT_CREATE` hem `PROCUREMENT_RECEIPT_POST` (katalogda POST, `STOCK_POST` bağımlılığı ile) gerekir; yalnızca taslak oluşturma yetkisi varsa buton devre dışı ve bilgi metni gösterilir.  
6. **Geçmiş:** Üst çubuktan açılır; arama ve CSV dışa aktarma. Eski **taslak** satırlarda **Post et** → `POST .../{id}/post` hâlâ geçerli.  
7. **Beklenen:** Seçilen depo `branch_id` şube ile uyumlu; malzeme dinamik paket ise satır reddi (backend + liste filtresi).

### S16 — Kasa tanımı + şube

1. **Finans / Kasa yaratma** (veya legacy kasa sayfası): **şube zorunlu**, varsayılan Merkez.  
2. **Beklenen:** `createCashJournal` `branch_id` ile kayıt.

### S17 — Banka hesabı tanımı + şube

1. **Banka tanım** ekranında şube seçimi.  
2. **Beklenen:** `createBnkacc` / API `branch_id` dolu.

### S18 — Fiş girişi: şube ve kasa/banka listesi

1. **Fiş girişi** → **şube** seç (varsayılan Merkez).  
2. Kasa veya banka fişi: açılır listede **yalnızca o şubeye** ait kasa defteri / GL banka.  
3. Şubeyi değiştir: önceki şubeye ait kasa/banka seçimi temizlenir.  
4. **Beklenen:** Taslakta kasa/banka `branch_id` = header `branch_id`; aksi halde backend **400/ValueError**.

### S19 — Fiş: kasa/banka şube uyumsuzluğu (API / negatif)

1. Header `branch_id` = A, kasa defteri `branch_id` = B ile taslak oluşturmayı dene.  
2. **Beklenen:** “Kasa defteri seçilen şubeye ait değil.” (veya banka için eşdeğer mesaj).

### S20 — Depolar arası transfer (çok şube)

1. Kaynak depo şube X, hedef şube Y (farklı şubeler).  
2. **Beklenen:** İş kuralına göre transfer kabul veya anlamlı hata; malzeme şube kapsamı her iki depo için geçerli olmalı.

### S21 — Yetkisiz / menü

1. Şube yönetimi izni olmayan kullanıcıda menü ve route.  
2. **Beklenen:** Katalog ile uyumlu gizleme veya 403.

### S10 (önceki) — Yetkisiz kullanıcı

Değişmedi; stok/mal kabul için ayrı izinler geçerli.

---

### S22 — Yeni malzeme: zorunlu alanlar ve odak (UI)

1. **Malzemeler** → **Yeni malzeme** (`/dashboard/materials/yeni`).  
2. **Zorunlu:** malzeme **adı**, **türü**, **genel birim** (temel ölçü birimi), **şube kapsamı** (en az bir şube veya «Tüm şubeler»). **Açıklama** alanı isteğe bağlıdır (gönderilmez veya boş bırakılabilir).  
3. Kayıt öncesi **onay penceresi** (`window.confirm`) gösterilir; iptal edilirse kayıt yapılmaz.  
4. **Beklenen:** Eksik zorunlu alanlarda sunucuya geçmeden anlamlı hata mesajı; ilgili input/select odakta.  
5. **Not:** İlk açılışta genel birime otomatik değer atanmaması beklenir (kullanıcı seçer).

### S23 — Yeni malzeme: numara ve “Sıradaki”

1. Malzeme türü seçilmeden **Sıradaki** (numara önizleme) kullanılamamalı veya tür seçimi istenmeli.  
2. Otomatik numara modunda numara, **kayıt anında** atanır; kullanıcı isterse önizleme için sıradaki numarayı alır.  
3. **Beklenen:** Duplicate numara backend’de reddedilir; kullanıcıya mesaj düşer.

### S24 — Yeni malzeme: kayıt davranışı (Enter ve onay)

1. Form alanlarında **Enter** ile doğrudan submit olmamalı (textarea hariç beklenen davranış).  
2. **Oluştur / Güncelle** öncesi tarayıcı **onay** diyaloğu (`window.confirm`) gösterilir.  
3. **Beklenen:** İptal edilirse kayıt yapılmaz.

### S25 — Yeni malzeme: marka ve para birimi

1. Genel verilerde **para birimi** ve **marka** doldurulur.  
2. Kayıt sonrası düzenleme ekranında veya API yanıtında değerler tutarlı görünür.  
3. **Beklenen:** `brand` ve `currency` alanları kayıtta korunur (tenant şemasında kolon senkronu gerekir).

### S26 — Mal kabul: direct-post API ve geri alınamazlık (manuel / API)

1. Yetkili kullanıcı ile geçerli satırlarla **Stoka işle** → onaylayın.  
2. **Beklenen:** `POST /api/v1/purchase-receipts/direct-post` **201/200** ve gövdede `status: posted`; aynı istekte taslak oluşturulmaz (kullanıcı akışında ayrı “taslak kaydet” yok).  
3. Yetkisiz veya yalnızca CREATE veya yalnızca POST izni: **403** veya UI’da işlem yapılamaz.  
4. Hata durumunda (ör. dinamik paket, SAS miktar aşımı): transaction rollback; kullanıcıya hata mesajı.

---

## Mal kabul — teknik referans (API / UI)

| Öğe | Açıklama |
|-----|----------|
| `POST /api/v1/purchase-receipts` | Yalnızca taslak oluşturur (entegrasyon / eski istemciler). |
| `POST /api/v1/purchase-receipts/direct-post` | `PurchaseReceiptCreate` gövdesi ile taslak + post ardışık; başarısızlıkta rollback. |
| `POST /api/v1/purchase-receipts/{id}/post` | Mevcut taslağı post eder (geçmiş taslaklar). |
| `require_all_permissions` | `deps.py` — direct-post için CREATE + POST. |
| Frontend | `createAndPostPurchaseReceipt` → `procurementApi.ts`; ekran `MalKabulScreen.tsx`; yedek UI `MalKabulScreen.snapshot.tsx`. |

---

## Otomatik test envanteri (pytest)

| Dosya | Konu |
|-------|------|
| `test_permissions.py` | İzin normalizasyonu |
| `test_material_bundle_schema.py` | bundle_type şema |
| `test_dynamic_bundle_procurement.py` | Dinamik paket + mal kabul taslak reddi; manuel 501; **`create_and_post` sıra doğrulaması** |
| `test_movement_types.py` | Hareket kataloğu |
| `test_stock_reversal_map.py` | İptal eşlemesi |
| `test_license_renewal.py` | Lisans |
| `test_fi_posting_service.py` | Muhasebe |
| `test_voucher_entry_validation.py` | Fiş tipi / tutar kuralları |
| `test_general_bank_code_schema.py` | Banka kodu şeması |
| **`test_branch_scope_and_finance.py`** | **Malzeme/cari şube şeması; depo/kasa/banka `branch_id`; kasa/boş branch_id; fiş kasa-banka şube hizası (mock)** |

---

## Frontend lint — bilinen teknik borç (örneklem)

| Dosya | Kural | Not |
|-------|--------|-----|
| `src/app/(dashboard)/layout.tsx` | `react-hooks/set-state-in-effect` | `setNestedNavExpanded`, `setSettingsMenuOpen` — effect içinde senkron setState; refaktör: türetilmiş state veya `useLayoutEffect` / event tabanlı senkronizasyon |

Tam proje `eslint` çalıştırması yavaş olabilir; CI’de paralel veya cache önerilir.

### ESLint borç özeti (tam `npm run lint`, 2026-04-18)

Komut: `cd ERP-Frontend && npm run lint` — süre ~1,5 dk, **çıkış kodu 1** (error nedeniyle).

| Metrik | Değer |
|--------|--------|
| Toplam problem | **101** |
| **error** | **77** |
| **warning** | **24** |

**Error kural / dosya dağılımı (özet):**

| Kural / kaynak | Adet | Ana dosyalar |
|----------------|------|----------------|
| `react-hooks/refs` (“Cannot access refs during render”) | **51** | `MaterialForm.tsx` — `GeneralStep` içinde `ref={...}` ile React 19 compiler uyumu; ref kullanımı render dışına taşınmalı veya bileşen yapısı sadeleştirilmeli |
| React Compiler: `Compilation Skipped: Existing memoization could not be preserved` | **11** | `SalesOrderDraftForm.tsx` (satır ~176) |
| `react-hooks/set-state-in-effect` | **9** | `layout.tsx` (2), `teklif-listesi/page.tsx`, `SalesOrderDraftForm.tsx`, `SalesQuoteWorkspace.tsx` (4), `SectionShortcutEditorModal.tsx` |
| `react-hooks/rules-of-hooks` (koşullu hook) | **6** | `procurement/talep/page.tsx` |

**Warning dağılımı:**

| Kural | Adet | Dosya |
|--------|------|--------|
| `@typescript-eslint/no-unused-vars` | **21** | `sales/siparis/page.tsx` (20), `SalesOrderDraftForm.tsx` (`mat`, 1) |
| `react-hooks/exhaustive-deps` | **4** | `stock/transfer/page.tsx` (2), `FisGirisForm.tsx` (2) |

---

## Sonuç

- **Backend:** `pytest` ile **60** test **passed** (2026-04-18).  
- **Frontend:** Mal kabul / procurement hedefli dosyalarda ESLint ve `tsc` temiz. Dashboard `layout.tsx` için bilinen **react-hooks/set-state-in-effect** uyarıları önceki raporda olduğu gibi geçerli olabilir; tam proje `npm run lint` ayrıca koşturulabilir.  
- **Regresyon önerisi:** Şube (S11–S21) + malzeme (S22–S25) + mal kabul **S15 / S26** smoke.  
- **Üretim:** İmaj güncellemesi için `docker compose build --pull` (üst bölümdeki komutlar).
