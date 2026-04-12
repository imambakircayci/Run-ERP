# RUN ERP — Entegrasyon / Senaryo test raporu

**Tarih:** 2026-04-12  
**Kapsam:** Cari, malzeme, paket, mal kabul, stok, depo, **şube (branch_id) kapsamı**, muhasebe kasa/banka/fiş; backend birim testleri, frontend doğrulama, Docker.

---

## Özet

| Alan | Sonuç |
|------|--------|
| Backend birim testleri (`pytest tests`) | **58 passed** |
| Şube şeması + fiş kasa/banka hizası (yeni) | `test_branch_scope_and_finance.py` — **14** senaryo |
| Dinamik paket + mal kabul / stok kuralları | Önceki rapor ile uyumlu; testler yeşil |
| Frontend `npm run lint` | **1 error** (`dashboard/layout.tsx` — effect içinde setState); **uyarılar** (`FisGirisForm`, stok transfer sayfası) |
| Tam E2E (tarayıcı + gerçek tenant DB) | Manuel senaryo listesi aşağıda; Playwright/API zinciri önerilir |

---

## Şube (branch) mimarisi — süreç özeti

| Katman | Davranış |
|--------|----------|
| **Master** | `branches`: `is_default`, `sort_order`, açıklama; tenant’ta **Merkez** varsayılan şube. CRUD + `PATCH` güncelleme. Menü: muhasebe → **Şube yönetimi** (`dashboard-accounting-branches`). |
| **Cari** | `partners.all_branches` + `partner_branches` ilişki tablosu. API: `all_branches`, `branch_ids`. `all_branches=true` iken `branch_ids` gönderilmemeli (şema reddeder). |
| **Malzeme / paket** | `material_master.all_branches` + `material_branches`. Aynı kural; stokta depo şubesine göre **malzeme şube kapsamı** kontrolü. |
| **Depo** | `warehouses.branch_id` zorunlu; oluşturma/güncellemede şube doğrulanır. UI: depo formu + liste şube filtresi. |
| **Mal kabul** | Önce **şube**, sonra o şubeye bağlı **depolar**; `warehouse_id` ile uyum. |
| **Kasa / banka** | `cash_journals.branch_id`, `bank_accounts.branch_id` zorunlu; tanım ekranlarında şube seçimi. |
| **Fiş (KOBİ)** | `VoucherEntryHeader.branch_id`; kasa ve GL banka satırları header şubesi ile **aynı** olmalı (`_assert_cash_bank_branch`). UI: şube seçilince kasa/banka listeleri filtrelenir. |

**Ayrım:** Banka hesabındaki **şube adı** (`branch_name`, fiziksel şube) ile ERP **şube master** (`branch_id`) farklı kavramlardır.

---

## Yapılan kod / test referansları (şube)

- **Backend şema:** `MaterialCreate` / `MaterialPatch`, `PartnerCreate`, `WarehouseCreate`, `BankAccountCreate`, `CashJournalCreate`, `BranchCreate`.
- **Backend servis:** `VoucherEntryService._assert_cash_bank_branch`, `create_draft` şube + kasa/banka hizası.
- **Frontend:** `BranchScopeFields`, `PartnerCariForm` (Şube kapsamı sekmesi), `MaterialForm` / `PackageMaterialWizard`, `depolar` sayfası, `MalKabulScreen`, `FisGirisForm`, kasa/banka tanım sayfaları, `accountingSetupApi` / `fiLedgerApi`.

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

Önceki senaryolar **S1–S10** geçerlidir. Aşağıdakiler **şube** odaklıdır; yetki ve lisans katalog anahtarları gerekir.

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

### S15 — Mal kabul: şube → depo

1. **Mal kabul** → önce **şube**, sonra o şubedeki **giriş deposu**.  
2. Çoklu depo kapalıyken bile şube filtresi uygulanır.  
3. **Beklenen:** Seçilen depo `branch_id` ile şube uyumlu; uyumsuz kombinasyon yok.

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

## Otomatik test envanteri (pytest)

| Dosya | Konu |
|-------|------|
| `test_permissions.py` | İzin normalizasyonu |
| `test_material_bundle_schema.py` | bundle_type şema |
| `test_dynamic_bundle_procurement.py` | Dinamik paket + mal kabul / 501 |
| `test_movement_types.py` | Hareket kataloğu |
| `test_stock_reversal_map.py` | İptal eşlemesi |
| `test_license_renewal.py` | Lisans |
| `test_fi_posting_service.py` | Muhasebe |
| `test_voucher_entry_validation.py` | Fiş tipi / tutar kuralları |
| `test_general_bank_code_schema.py` | Banka kodu şeması |
| **`test_branch_scope_and_finance.py`** | **Malzeme/cari şube şeması; depo/kasa/banka `branch_id`; kasa/boş branch_id; fiş kasa-banka şube hizası (mock)** |

---

## Sonuç

- **Şube master**, **cari/malzeme kapsamı**, **depo**, **mal kabul**, **kasa/banka** ve **fiş** uçları tek bir iş kuralı çizgisinde hizalanmış durumda; backend’de şema ve fiş hizası **birim testleriyle** doğrulanıyor.  
- **58** pytest senaryosu geçti (`python -m pytest tests -q`).  
- Frontend lint: **layout.tsx** hatası ve birkaç uyarı teknik borç olarak kaldı; şube filtrelemesi için `FisGirisForm` uyarıları ileride `useEffect` bağımlılıkları ile sadeleştirilebilir.  
- Üretim için imaj güncellemesi: `docker compose build --pull` (bkz. üst bölüm).
