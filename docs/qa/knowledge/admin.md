# QA Bilgi Tabanı — Admin / Ayarlar (Admin / Settings)

> Bu dosya çekirdek iş zincirinin **dışında** kalan iki ayrı dünyayı kapsar:
> (1) **Sistem yönetimi** (`admin.py` + `admin_tables.py`) — tüm tenant'ları yöneten,
>     `X-System-API-Key` ile korunan destek/operasyon paneli; ve
> (2) **Tenant-içi ayarlar** (settings ekranları) — bir şirketin kendi kullanıcı,
>     stok ve satış-paket tercihlerini yönettiği, normal JWT oturumuyla korunan alan.
> Bu ikisi **farklı kimlik doğrulama mekanizmaları** kullanır; karıştırılmamalıdır.

---

## 1. Genel Bakış

Run ERP'de "admin" tek bir modül değil, **üç farklı katman** olarak dağılmıştır:

| Katman | Ne yapar | Koruma | Şema |
|---|---|---|---|
| **A. Sistem admin** (`admin.py`) | Tenant oluştur/listele/pasifleştir, ekran override (paket), partner kodu seed'leri, genel banka kodları, TCMB kurları | `X-System-API-Key` header (tek sistem anahtarı) | `public` |
| **B. Destek aracı** (`admin_tables.py`) | SE16N benzeri **genel tablo/belge görüntüleyici-düzenleyici**: bir tenant şemasındaki her tabloyu listele/oku/düzelt/ekle/sil | `X-System-API-Key` header | hedef tenant şeması (`SET search_path`) |
| **C. Tenant-içi ayar** (settings ekranları) | Şirketin kendi kullanıcılarını ekleme, stok çoklu-depo bayrağı, satış-paket görünüm ayarları | Normal **JWT** + tenant header; bazı uçlarda `is_superuser`/`is_primary_admin` | hedef tenant şeması |

**Önemli ayrım:**
- **A ve B** sistem operatörü (Run ERP'yi işleten ekip) içindir; tenant kullanıcısı bunlara erişemez. Tek bir paylaşılan sistem anahtarıyla korunur (rol/kullanıcı yok).
- **C** her şirketin kendi yöneticisi içindir; normal uygulama oturumuyla çalışır.

**`admin_tables.py` (destek aracı) tam olarak neyi yönetir:** Bir müşteri bir süreçte hata aldığında destek ekibinin ilgili şirketin **ham veritabanı kayıtlarını** (belge başlık + satırları, ana veri kartları) inceleyip elle düzeltebildiği bir SE16N/SM30 benzeri araçtır. Tablolar **model metadata'sından dinamik keşfedilir**; elle tanımlı belge listesi yoktur. Belge yapısı (başlık + satır) ve süreç zincirleri **FK grafiğinden otomatik türetilir** (CASCADE FK → satır tablosu; CASCADE-olmayan FK → süreç kenarı). Bu araç **iş kuralı / servis katmanını tamamen bypass eder** — doğrudan SQL `update/insert/delete` çalıştırır (bkz. §6, en kritik risk).

---

## 2. Veri Modeli

### 2.1 Sistem admin tarafından yönetilen `public` şema varlıkları

Bu tablolar **tenant-bağımsız** (`Base`, `__table_args__ = {"schema": "public"}`), `X-Tenant-ID` header'ı **gerektirmez**:

| Tablo (public) | Model | Yöneten uç | İçerik |
|---|---|---|---|
| `tenants` | `Tenant` (`models/tenant.py`) | `admin.py` + `tenants.py` | Şirket kaydı: `name`, `slug`, `schema_name`, `api_key`, `seat_limit`, `is_active`, `stock_multi_warehouse_enabled`, `screen_override_route_ids` (JSONB) |
| `partner_code_settings` | `PartnerCodeSetting` | `admin.py` | Cari kodu üretim seed'leri (grup kodu → 10 haneli başlangıç) |
| `general_bank_codes` | `GeneralBankCode` | `admin.py` | Genel banka kodu referans tablosu (`bankcode`+`bank` bileşik anahtar) |
| `exchange_rates` | `ExchangeRate` | `admin.py` (+ `exchange_rates.py`) | TCMB günlük kurları (tenant-bağımsız, `rate_date`+`currency_code`+`rate_type` unique) |
| `registration_requests` | — | dolaylı (`list_tenants_for_admin` okur) | Kayıt başvuruları (iletişim/paket bilgisi) |

### 2.2 Tenant-içi ayar verisi

| Ayar | Nerede tutuluyor | Set eden uç |
|---|---|---|
| **Çoklu depo bayrağı** `stock_multi_warehouse_enabled` | **`public.tenants`** kolonunda (tenant-bazlı ama public tabloda) | `PATCH /api/v1/stock/tenant-settings` (tenant JWT) — `TenantStockSettingsService.update_multi_warehouse` |
| **Ekran override / paket** `screen_override_route_ids` | `public.tenants` (JSONB liste) | `PATCH /api/v1/admin/tenants/{id}/screen-overrides` (**sistem anahtarı**) |
| **Satış-paket görünüm ayarları** | tenant şemasında `sales_settings` tablosu (tek satır) | `PATCH /api/v1/sales/settings` (tenant JWT) |
| **Kullanıcılar** | tenant şemasında `users` tablosu | `POST /api/v1/users` (tenant JWT, yönetici) |

> **DİKKAT — `delivery_note_policy` bir tenant bayrağı DEĞİLDİR.** Görev tanımında "tenant bayrağı" olarak geçer ama koddan doğrulandı: `delivery_note_policy` (REQUIRED / NOT_USED) **satış siparişi başlık alanıdır** (`schemas/sales.py`), her siparişte ayrı seçilir; admin/ayar ekranında set edilen tenant düzeyinde bir bayrak yok. Tenant düzeyinde set edilen tek davranış bayrağı `stock_multi_warehouse_enabled`'dır.

### 2.3 Kullanıcı yönetim ekranı hangi tabloyu kullanıyor

Tenant-içi "Kullanıcılar" ekranı (`dashboard/settings/kullanicilar`) **tenant şemasındaki `users`** tablosunu kullanır (`GET/POST /api/v1/users`). Sistem admin tarafındaki kullanıcı özeti (`GET /api/v1/tenants/{id}/users-overview`) de aynı `<schema>.users` tablosunu **ham SQL** ile okur. `users` tablosu destek aracında (`admin_tables`) **gizlidir** (`HIDDEN_TABLES`), yani SE16N aracıyla düzenlenemez.

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Sistem admin yetkisi nasıl kontrol ediliyor
- **Tek mekanizma:** `verify_system_api_key` (deps.py) — `X-System-API-Key` header'ı `settings.SYSTEM_API_KEY` ile **tam eşitlik** karşılaştırması. Rol/kullanıcı/kapsam yok; **paylaşılan tek sistem sırrı**.
- `admin.py` `/login` ucu: `system_key` body'de doğrulanır, doğruysa `{"sub":"system-admin","role":"admin"}` payload'lu JWT üretir. **Ama bu admin JWT hiçbir admin ucunda kullanılmaz** — tüm admin/admin_tables uçları yine `X-System-API-Key` header'ı bekler (token değil). Frontend `adminStore` hem `systemKey` hem `token` tutar; isteklerde header olarak `systemKey` gönderilir (bkz. `adminApi.ts` — her çağrıda `X-System-API-Key`).

### 3.2 Tenant-içi kullanıcı yönetimi & rol atama
- Kullanıcı **listeleme/oluşturma** uçları `require_tenant_user_manager`'a bağlı: yalnız `is_superuser` **veya** `is_primary_admin`. Diğer kullanıcılar 403.
- **Seat limiti:** yeni aktif kullanıcı eklenirken `tenant.seat_limit`'e karşı `users WHERE is_active` sayımı kontrol edilir; dolu ise **409** (`seat_limit` default model'de 999 ama `create_tenant` tenant'ı `seat_limit=0` ile açar — bkz. §6).
- Yeni kullanıcı **her zaman** `is_superuser=False, is_primary_admin=False, email_verified=True, must_change_password=False` ile açılır. **Tenant-içi ekrandan rol/süper kullanıcı ataması YOK** — alt kullanıcı her zaman alt kullanıcıdır.
- E-posta **global benzersizlik** (`GlobalUserEmailService.assert_email_unique_globally`) + tenant-içi benzersizlik kontrolü.
- Süper kullanıcı bayrağı yalnız **sistem admin** tarafından değiştirilebilir: `PATCH /api/v1/tenants/{id}` `primary_user_is_superuser` → `TenantService._update_primary_user_access` (tenant'ın ilk/ana kullanıcısını günceller; ana kullanıcı süper değilse diğer kullanıcıların ACL'sini temizler).

### 3.3 Hangi ayarlar değiştirilebiliyor
- **Sistem admin (sistem anahtarı):** tenant oluştur; `is_active` (tenant + tüm kullanıcıları aktif/pasif); ana kullanıcı süper bayrağı; `screen_override_route_ids` (geçerli route id doğrulaması — `get_all_route_ids`'de olmayan id → 400); partner kodu seed'leri; banka kodları (CRUD); TCMB kuru çekme.
- **Tenant kullanıcısı (JWT):** stok çoklu-depo bayrağı; satış-paket görünüm ayarları; kendi kullanıcılarını ekleme.

### 3.4 Satış paket ayarı
- `sales_settings` (tenant şeması, tek satır) yalnız **görünüm/düzenleme bayraklarını** taşır: `show_package_components_on_order_screen/output/invoice`, `allow_package_component_price_edit`, `allow_cumulative_package_price_edit`. Hepsi `bool`.
- `GET/PATCH /api/v1/sales/settings` — normal JWT (`get_current_user`), özel bir yönetici guard'ı **yoktur** (herhangi bir oturumlu kullanıcı değiştirebilir — DOĞRULANMALI: ekran yetkisiyle kısıtlanıyor olabilir).
- "Satış paketleri" (`/sales/packages`) ise ayar değil **ana veri**: paket/set tanımı (liste→detay, durum makinesi draft/active/passive, klonlama, soft-delete). Bu satış modülüne aittir, admin değil.

---

## 4. API Yüzeyi

### 4.1 `admin.py` (`/api/v1/admin`) — hepsi `X-System-API-Key` (login hariç)
| Method | Yol | İşlev |
|---|---|---|
| POST | `/login` | Sistem anahtarıyla admin JWT üretir (pratikte uçlarda kullanılmıyor) |
| POST | `/tenants` | Tenant oluştur (= `tenants.py` POST ile aynı servis) |
| GET | `/tenants/{id}/screen-overrides` | Ekran override + paket varsayılanları |
| PATCH | `/tenants/{id}/screen-overrides` | Override route id listesini güncelle (route id doğrulamalı) |
| GET / PUT | `/partner-code-settings` | Cari kodu seed listesi / toplu kaydet |
| GET / POST / PUT / DELETE | `/general-bank-codes` | Genel banka kodu CRUD |
| GET | `/exchange-rates` | Tarih bazlı kur listele (fallback günleri ile) |
| POST | `/exchange-rates/pull` | TCMB'den kur çek + upsert |

### 4.2 `admin_tables.py` (`/api/v1/admin`) — destek aracı, hepsi `X-System-API-Key`
| Method | Yol | İşlev |
|---|---|---|
| GET | `/catalog` | FK'dan türetilmiş süreçler + belgeler + tüm tablolar (modül + etiket) |
| GET | `/tables/{table_key}/columns` | Tablo sütun meta (veri çekmeden, SE16N seçim ekranı) |
| GET | `/tenants/{tenant_id}/documents/{doc_key}` | Bir tablonun kayıtları (sayfalı; metin/tür/sütun filtreli) |
| GET | `/tenants/{tenant_id}/documents/{doc_key}/rows/{row_id}` | Belge tamamı: başlık + tüm satır tabloları |
| GET | `/tenants/{tenant_id}/lookup/{ref_table}` | FK düzenlerken isimle arama |
| **PUT** | `/tenants/{tenant_id}/tables/{table_key}/rows/{row_id}` | **Tek satır ham UPDATE** (sistem alanları kilitli) |
| **POST** | `/tenants/{tenant_id}/tables/{table_key}/rows` | **Ham INSERT** |
| **DELETE** | `/tenants/{tenant_id}/tables/{table_key}/rows/{row_id}` | **Ham DELETE** |

- `tenant_id` → `_resolve_schema`: tenant doğrulanır, `schema_name` regex kontrolü (`SCHEMA_NAME_PATTERN`), `SET search_path TO "<schema>", public`. Geçersiz/bulunmayan tenant → 404/400.
- Kilitli kolonlar: `id`, `created_at`, `updated_at` + tüm primary key'ler. Gizli tablolar: `tenants`, `registration_requests`, `users`.

### 4.3 `tenants.py` (`/api/v1/tenants`)
| Method | Yol | Koruma | İşlev |
|---|---|---|---|
| POST | `` | sistem anahtarı | Tenant oluştur |
| GET | `` | sistem anahtarı | Admin tenant listesi (kullanım istatistikleri + ana kullanıcı) |
| GET | `/{id}/users-overview` | sistem anahtarı | Tenant kullanıcı özeti (ham SQL) |
| PATCH | `/{id}` | sistem anahtarı | `is_active` ve/veya `primary_user_is_superuser` güncelle |
| GET | `/current-summary` | **tenant JWT** | Mevcut tenant özeti (kullanıcı sayıları) |

### 4.4 Tenant-içi ayar uçları (tenant JWT)
- `GET/POST /api/v1/users` — kullanıcı listele/ekle (`require_tenant_user_manager`).
- `GET/PATCH /api/v1/stock/tenant-settings` — çoklu depo bayrağı (`get_current_user`).
- `GET/PATCH /api/v1/sales/settings` — satış-paket görünüm ayarları (`get_current_user`).

---

## 5. Modüller-Arası Kontratlar

### GİDEN (admin/ayar değişikliği → diğer modüller)
- **`stock_multi_warehouse_enabled`** (`public.tenants`) → **Stok / Satış / Üretim / Mal kabul** akışlarını etkiler. `get_tenant_session` her istekte `request.state.stock_multi_warehouse_enabled`'a yazar; depo seçimi/zorunluluğu ve çoklu-depo davranışı buna bağlı. **Bu bayrak hem tenant JWT ucundan (`/stock/tenant-settings`) hem de teorik olarak destek aracından (`tenants` gizli olduğu için aslında SE16N'den DEĞİL) değiştirilebilir.** Değişiminin tüm dokunan modüllerde regresyon testi gerektirir (R-5 çoklu depo körlüğü ile ilişkili).
- **`screen_override_route_ids`** (paket) → navigasyon/yetki kataloğu; hangi ekranların tenant'ta görüneceğini belirler. Authorization modülüyle birlikte değerlendirilmeli.
- **Partner kodu seed'leri** → **Cari/Partner** modülü: yeni cari kodu üretiminde (`preview_next_code`) bu seed'ler okunur (10 haneli, grup ilk hanesi).
- **Banka kodları / kurlar** → Finans/Kasa-Banka, döviz çevrim. Kurlar tenant-bağımsız (tüm tenant'lar aynı `public.exchange_rates`'i paylaşır).
- **Kullanıcı oluşturma/pasifleştirme** → **auth**: `users` tablosu, JWT oturum doğrulaması (`get_current_user`). Tenant pasifleştirme tüm kullanıcıları pasife alır → girişleri engellenir (`get_tenant_session` `is_active` kontrolü).
- **Destek aracı yazma uçları (PUT/POST/DELETE)** → **HER modül**: ham SQL ile herhangi bir tenant tablosuna yazar; iş kuralı/stok bakiyesi/durum hesabı bypass edilir. Stok hareketi satırını elle değiştirirse `stock_balances` ile **tutarsızlık** doğar (servis yeniden hesaplamaz).

### GELEN (admin'in bağlı olduğu)
- **auth / güvenlik:** sistem anahtarı (`SYSTEM_API_KEY` config); tenant-içi uçlarda JWT + `is_superuser`/`is_primary_admin`.
- **Tenant ayarları / tenant servisi:** `TenantService` (şema oluşturma, kullanıcı sayımı, ana kullanıcı yönetimi).
- **Navigation catalog:** `get_all_route_ids` (ekran override doğrulaması).

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

> Not: `docs/qa/sistem-zayif-yonler.md` admin/yetki konusunda **kayıt içermiyor** — aşağıdakiler bu QA turunda koddan tespit edildi.

| # | Bulgu | Kaynak | Şiddet |
|---|---|---|---|
| **AD-1** | **Destek aracı (`admin_tables`) iş kuralını tamamen bypass eder.** PUT/POST/DELETE doğrudan SQL çalıştırır; stok bakiyesi/cari bakiyesi/belge durumu **yeniden hesaplanmaz**, guard'lar (`assert_material_usable` vb.) çalışmaz. Bir `stock_movements` satırı elle değişirse `stock_balances` ile sapma kalıcı olur. | `admin_tables.py` `update/insert/delete_table_row` | **YÜKSEK** (veri bütünlüğü) |
| **AD-2** | **Tek paylaşılan sistem anahtarı, rol/iz/oran sınırı yok.** Tüm sistem-admin ve destek-aracı uçları aynı `X-System-API-Key` string eşitliğiyle korunur. Kullanıcı bazlı yetki, audit log, anahtar rotasyonu görünmüyor. Anahtar sızarsa **tüm tenant'ların tüm verisi** okunabilir/değiştirilebilir. | `deps.verify_system_api_key`; `admin*.py` | **YÜKSEK** |
| **AD-3** | **`admin /login` ölü uç.** Üretilen admin JWT hiçbir uçta kabul edilmiyor; uçlar yine sistem anahtarı bekliyor. Token tabanlı admin oturumu eksik/yarım. | `admin.py:/login` vs. tüm uçlar | ORTA (yapısal kafa karışıklığı) |
| **AD-4** | **Seat limiti default tutarsızlığı.** Model `seat_limit=999` default; ama `TenantService.create_tenant` tenant'ı **`seat_limit=0`** ile açar. `users.py` create akışı `getattr(tenant,"seat_limit",999) or 999` ile **0'ı 999'a yükseltir** → limit `0` iken aslında 999 uygulanır. Niyet belirsiz; seat limiti pratikte zorlanmıyor olabilir. | `tenant_service.create_tenant`; `users.py` create | ORTA (DOĞRULANMALI) |
| **AD-5** | **`public` referans tabloları admin_tables'da tenant-içiymiş gibi listeleniyor.** `partner_code_settings`, `general_bank_codes`, `exchange_rates`, `sales_settings` MASTER_TABLES/TABLE_META'da var ve tenant search_path altında okunur. Public tablolar tüm tenant'larca paylaşıldığından, destek aracında "X tenant'ı için banka kodu" düzenlemek aslında **tüm tenant'ları** etkiler. | `admin_tables.MASTER_TABLES`; ilgili modeller `{"schema":"public"}` | ORTA (yanıltıcı kapsam — DOĞRULANMALI hangi tablo gerçekten public) |
| **AD-6** | **Satış ayarları yönetici guard'sız.** `/sales/settings` PATCH yalnız `get_current_user` ister; alt kullanıcı da paket görünüm/fiyat-düzenleme bayraklarını değiştirebilir görünüyor. | `sales_settings.py` | DÜŞÜK (DOĞRULANMALI — ekran yetkisi ayrı katmanda olabilir) |
| **AD-7** | **Tenant-içi ekrandan rol yükseltme yok ama frontend guard'ı yalnız UI.** `kullanicilar` ekranı `canManageUsers`'ı UI'da kontrol eder; gerçek koruma backend `require_tenant_user_manager`'da (iyi). Ancak süper/ana-yönetici ataması yalnız sistem anahtarıyla yapılabildiğinden tenant kendi içinde ikinci yönetici **atayamaz** (operasyonel kısıt). | `users.py`; `tenants.py` PATCH | DÜŞÜK (tasarım kısıtı) |

**Admin yetkisi backend route düzeyinde zorlanıyor mu? — EVET, ama tek anahtarla.** Tüm `admin.py`/`admin_tables.py`/sistem-`tenants.py` uçları `dependencies=[Depends(verify_system_api_key)]` ile **route düzeyinde** korunuyor (ön yüz atlansa da arka uç tutar). Tenant-içi kullanıcı uçları `require_tenant_user_manager` ile gerçek backend guard'a sahip. Zafiyet yetkinin **olmaması** değil, **granülerlik/audit/anahtar yönetimi** eksikliği (AD-1, AD-2).

---

## 7. Test Girdileri & Edge Case'ler

**Sistem admin / destek aracı:**
- Yanlış / eksik `X-System-API-Key` → tüm admin uçları `SystemAPIKeyError` (401/403). Header'sız istek → 422 (zorunlu header).
- `screen-overrides` PATCH'e `get_all_route_ids` dışında bir route id → 400 (`Geçersiz route id`).
- `documents/{doc_key}` gizli tablo (`tenants`/`users`/`registration_requests`) → 404.
- `tables/.../rows` PUT ile `id`/`created_at`/`updated_at` veya PK değiştirme → 400 (`düzenlenemez`).
- Geçersiz tenant_id (UUID değil) → 400; var olmayan tenant → 404; `schema_name` regex'e uymuyorsa → 400.
- FK kısıt ihlali yaratan ham INSERT/DELETE → DB reddeder, 400 (`Veritabanı bu kaydı reddetti: ...`).
- **AD-1 testi:** bir `stock_movements` satırının `quantity`'sini destek aracıyla değiştir → `stock_balances` değişmiyor mu (tutarsızlık doğmalı, regresyon kanıtı).
- **AD-5 testi:** tenant A için `general_bank_codes` satırı düzenle/sil → tenant B'de de değişti mi (public paylaşım kanıtı).

**Tenant-içi ayar:**
- Alt kullanıcıyla `GET/POST /api/v1/users` → 403 (`require_tenant_user_manager`).
- Seat limiti dolu (aktif sayı ≥ `seat_limit`) iken aktif kullanıcı ekleme → 409 (AD-4'e dikkat: 0 limit 999'a yükseliyor, gerçek bloklamayı doğrula).
- Global'de kullanılan e-posta ile kullanıcı ekleme → benzersizlik hatası.
- Zayıf şifre / şifre uyuşmazlığı → ön yüz + backend kuralları.
- `stock/tenant-settings` PATCH ile çoklu depo aç/kapat → sonraki satış/stok/üretim akışında depo davranışı değişti mi (R-5 zinciri).
- `sales/settings` PATCH alt kullanıcıyla → geçiyor mu (AD-6 doğrulaması).

---

## 8. Kaynak Dosyalar

**Backend:**
- `ERP-Backend/backend/app/api/v1/admin.py` — sistem admin uçları (login, tenant, override, partner kodu, banka kodu, kur)
- `ERP-Backend/backend/app/api/v1/admin_tables.py` — SE16N destek aracı (katalog + ham CRUD)
- `ERP-Backend/backend/app/api/v1/tenants.py` — tenant CRUD + users-overview + current-summary
- `ERP-Backend/backend/app/api/v1/users.py` — tenant-içi kullanıcı listele/ekle (`require_tenant_user_manager`)
- `ERP-Backend/backend/app/api/v1/sales_settings.py` — satış-paket görünüm ayarları
- `ERP-Backend/backend/app/api/v1/stock.py` — `tenant-settings` (çoklu depo bayrağı)
- `ERP-Backend/backend/app/api/deps.py` — `verify_system_api_key`, `require_tenant_user_manager`, `require_superuser`, `get_tenant_session`
- `ERP-Backend/backend/app/services/tenant_service.py` — şema/kullanıcı yönetimi, ana kullanıcı, kullanım istatistikleri
- `ERP-Backend/backend/app/services/tenant_stock_settings_service.py` — çoklu depo bayrağı
- `ERP-Backend/backend/app/services/partner_code_setting_service.py` — cari kodu seed/üretim
- `ERP-Backend/backend/app/models/tenant.py` — `Tenant` (public): `seat_limit`, `stock_multi_warehouse_enabled`, `screen_override_route_ids`
- `ERP-Backend/backend/app/models/{partner_code_setting,general_bank_code,exchange_rate}.py` — public referans tabloları
- `ERP-Backend/backend/app/core/config.py` — `SYSTEM_API_KEY`

**Frontend:**
- `ERP-Frontend/src/features/admin/services/adminApi.ts` — admin + destek aracı API istemcisi (`X-System-API-Key`)
- `ERP-Frontend/src/features/admin/store/adminStore.ts` — sessionStorage'da `systemKey`+`token`
- `ERP-Frontend/src/features/admin/adminUi.tsx` — admin paneli UI
- `ERP-Frontend/src/features/settings/services/tenantUsersApi.ts` — tenant-içi kullanıcı API
- `ERP-Frontend/src/features/settings/components/SettingsSectionNav.tsx` — ayar bölüm navigasyonu
- `ERP-Frontend/src/app/(dashboard)/dashboard/settings/page.tsx` — ayar hub
- `ERP-Frontend/src/app/(dashboard)/dashboard/settings/kullanicilar/page.tsx` — kullanıcı yönetim ekranı
- `ERP-Frontend/src/app/(dashboard)/dashboard/settings/satis-paket/page.tsx` — satış-paket ekranı
