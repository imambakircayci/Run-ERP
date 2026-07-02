# QA Bilgi Tabanı — Tenant / Kayıt (Tenant / Registration)

> Multi-tenant mimarinin kalbi. Bu modül, çekirdek iş zincirinin (`_relations.md`)
> üzerinde çalıştığı **kiracı izolasyon zemini**ni kurar: her tenant ayrı bir
> PostgreSQL **şeması**dır; tablolarda `tenant_id` kolonu yoktur, izolasyon
> `SET search_path` ile sağlanır. Tüm bulgular koddan doğrulanmıştır; emin
> olunmayanlar **DOĞRULANMALI** etiketlidir.

---

## 1. Genel Bakış (kiracı yaşam döngüsü)

İki giriş kapısı vardır; ikisi de aynı `TenantService.create_tenant` çekirdeğine iner:

1. **Self-servis kayıt (signup)** — `POST /api/v1/registrations` (public, kimlik doğrulamasız).
   `RegistrationService.signup` → `create_tenant`. Kullanıcı şifresini formda belirler;
   **e-posta doğrulaması yapılmaz** (`admin_email_verified=True`), şifre değiştirme zorunlu
   değildir (`must_change_password=False`), ilk kullanıcı **superuser değildir**
   (`admin_is_superuser=False`). KVKK/sözleşme onayları aynı işlemde kaydedilir.
2. **Sistem/admin tenant açma** — `POST /api/v1/tenants` (yalnız `X-System-API-Key`).
   `TenantService.create_tenant` doğrudan; varsayılanlarla (admin **superuser=True**,
   email doğrulanmamış).

Yaşam döngüsü adımları (kod sırası, `create_tenant` içinde — `tenant_service.py:59`):

```
kayıt formu / admin isteği
   │  (signup'ta önce KVKK/sözleşme onayı zorunluluğu Pydantic'te doğrulanır)
   ▼
1. E-posta GLOBAL tekillik kontrolü (tüm şemalar taranır)  ── GlobalUserEmailService
   ▼
2. schema_name üret: "tenant_" + uuid4().hex[:12]   (örn. tenant_a1b2c3d4e5f6)
   ▼
3. ŞEMA + TABLO oluştur (ayrı bağlantı, kendi tx'inde commit'lenir!)  ── _create_schema_and_tables
      • CREATE SCHEMA IF NOT EXISTS
      • TenantBase.metadata.create_all  (tüm modül tabloları)
      • sistem ölçü birimleri seed (9 adet)
      • MAIN / "Merkez" şube seed (branches)
   ▼
4. public.tenants satırı ekle (name, slug, schema_name, api_key, seat_limit=0)
   ▼
5. İlk admin kullanıcı yarat (tenant şemasının users tablosuna, ham SQL INSERT)
   ▼
6. (signup) RegistrationConsent kayıtları (terms / kvkk_notice / marketing)
   ▼
GİRİŞ: login e-postaya göre tenant'ı çözer → search_path o şemaya kurulur
```

**Kritik mimari not:** Adım 3 (`_create_schema_and_tables`) **ayrı bir bağlantıda
`engine.begin()` ile açılır ve kendi içinde commit edilir**. Yani şema+tablolar,
`public.tenants` satırı ve consent kayıtları **aynı transaction'da değildir**. Şema
oluşturulduktan sonra adım 4-6 başarısız olursa, ortada **`public.tenants` kaydı
olmayan yetim (orphan) bir şema** kalır (bkz. §6).

---

## 2. Veri Modeli

Tenant kontrol tabloları **`public` şemasında**dır (global), `Base`'ten türer.
İş verisi tabloları her tenant şemasındadır (`TenantBase`).

### `public.tenants` (`models/tenant.py`)
| Alan | Tip | Not |
|---|---|---|
| `id` | UUID PK | |
| `name` | String(255) | Şirket adı (ham) |
| `slug` | String(255) **UNIQUE**, index | `generate_slug(name)`; çakışırsa `-1`, `-2`… |
| `schema_name` | String(63) **UNIQUE**, index | `tenant_` + uuid4 hex[:12] |
| `api_key` | String(255) **UNIQUE** | `secrets.token_urlsafe(32)` |
| `seat_limit` | Integer | **`create_tenant` her zaman 0 yazar**; model default 999, sync default 999 |
| `is_active` | Boolean | default True |
| `stock_multi_warehouse_enabled` | Boolean | default false |
| `screen_override_route_ids` | JSONB | Ekran/menü override listesi |
| `created_at` / `updated_at` | TIMESTAMPTZ | |

> Tenant–kullanıcı eşleşmesi tabloda **yok**: kullanıcılar tenant'ın **kendi şemasındaki
> `users`** tablosunda yaşar. Bir e-postanın hangi tenant'a ait olduğu ancak şemalar
> taranarak bulunur (§3 login çözümleme).

### `public.registration_requests` (`models/registration.py`)
`company_name, contact_name, contact_email, contact_phone, requested_user_count(def 1),
status(def "pending"), admin_notes, tenant_id(FK→tenants, nullable),
selected_package_name`.

> **ÖNEMLİ:** Bu tablo **mevcut signup akışında HİÇ yazılmıyor.** `RegistrationRequest`
> sınıfı kodda hiçbir yerde `add()`/insert edilmiyor (yalnız `RegistrationRepository`
> ile **okunuyor**: `list_tenants_for_admin` her tenant için ilişkili başvuruyu
> arar — fiilen daima `None` döner). Admin listesindeki `registration_contact_*`,
> `requested_user_count`, `selected_package_name` alanları bu yüzden pratikte boş kalır.
> Tablo eski/atıl bir tasarım kalıntısı görünüyor (admin_tables'ta da gizli). **DOĞRULANMALI:**
> başka bir branch/akış bu tabloyu dolduruyorsa not güncellenmeli.

### `public.registration_consents` (`models/registration_consent.py`)
KVKK ispat kaydı. `tenant_id(FK→tenants, ON DELETE SET NULL), contact_email,
consent_type, granted(bool), document_version, ip_address, user_agent, created_at`.
- Her onay türü için **ayrı satır**: `terms`, `kvkk_notice`, `marketing`.
- `terms`/`kvkk_notice` daima `granted=True` (zorunlu olduğundan); `marketing`
  kullanıcı seçimi (verilmese bile `granted=False` ile kayıt tutulur — seçeneğin
  sunulduğunu ispatlamak için).
- `document_version` = `CONSENT_DOCUMENT_VERSION = "2026-05-21"` (backend) ve frontend
  `LEGAL_DOCUMENT_VERSION` ile eşleşmeli.

### Tenant şeması `users` tablosu (ilgili alanlar)
`id, email, hashed_password, full_name, is_active, is_superuser, is_primary_admin,
permissions(JSONB '[]'), must_change_password, email_verified, email_verification_token,
password_reset_token, ui_layout` (kolon listesi `tenant_service.py` + `tenant_schema_sync_service.py`).

**Benzersizlik kuralları:**
- **E-posta: GLOBAL tekil** (sistem genelinde bir e-posta = bir hesap). Bu DB kısıtı
  DEĞİL; `GlobalUserEmailService` tüm aktif/tüm tenant şemalarını döngüyle tarayarak
  uygulanan **uygulama-katmanı** kuralıdır. Eşzamanlılık riski açıktır (§6).
- `tenants.slug`, `tenants.schema_name`, `tenants.api_key`: DB UNIQUE.
- `users.email` tenant şeması içinde tekil (repository `get_by_email`).

---

## 3. İş Kuralları & Doğrulamalar

### Kayıt (signup) akışı — `RegistrationService.signup`
- **Onam zorunluluğu** Pydantic katmanında (`schemas/registration.py`): `accepted_terms`
  ve `accepted_kvkk_notice` False ise `model_validator` ValueError fırlatır → kayıt olmaz.
  `accepted_marketing` opsiyonel.
- **Şifre politikası**: `validate_password_strength` — en az bir küçük, bir büyük harf,
  bir rakam, bir özel karakter; 8–128 karakter.
- **E-posta normalize**: `strip().lower()`; global tekillik signup'ta **iki kez** kontrol
  edilir (önce `RegistrationService`, sonra `create_tenant` içinde tekrar).
- Onay kayıtları `_record_consents` ile **session'a eklenir** (commit dış katmanda).

### Yeni tenant şeması nasıl oluşuyor — `_create_schema_and_tables` (`tenant_service.py:243`)
- `schema_name` `SCHEMA_NAME_PATTERN = ^tenant_[a-f0-9]{8,32}$` ile doğrulanır
  (SQL enjeksiyon savunması — şema adı f-string ile sorguya gömüldüğü için kritik).
- `engine.begin()` ile **ayrı bağlantı**: `CREATE SCHEMA IF NOT EXISTS` →
  `SET search_path` → `TenantBase.metadata.create_all` (tüm modül tabloları
  metadata'dan oluşturulur) → sistem birimleri → MAIN şube.
- **Tablolar Alembic ile DEĞİL, SQLAlchemy `create_all` ile kurulur** (bkz. §5/§6 drift riski).

### Açılışta otomatik seed edilen başlangıç verisi (yeni tenant — `create_tenant` yolu)
`create_tenant` → `_create_schema_and_tables` içinde **sadece şunlar** seed edilir:

| Seed | Adet / Değer | Kaynak |
|---|---|---|
| **Ölçü birimleri** (`units_of_measure`, `is_system=true`) | **9**: ADET, KG, G, M, M2, M3, LT, PK, KOLI | `core/system_uoms.py` |
| **Merkez şube** (`branches`) | **1**: code `MAIN`, name `Merkez`, `is_active=true` | `tenant_service.py:254` |
| **İlk admin kullanıcı** (`users`) | **1** (form/istek verisi) | `_create_admin_user` |

> **DİKKAT — seed asimetrisi (en kritik gözlem):** `create_tenant` yolundaki MAIN şube
> INSERT'i `is_default`/`sort_order` **set ETMEZ** (sadece `id, code, name, is_active`).
> Aşağıdaki seed'ler **yalnız `TenantSchemaSyncService.sync_existing_schemas`**
> (uygulama açılış lifespan'ı) içinde yapılır, `create_tenant` içinde **YAPILMAZ**:
> - **Kasa işlem tipleri** (`cash_transaction_types`) — **22 satır** (`_seed_cash_transaction_types`)
> - **Tevkifat kodları** (`withholding_code_settings`) — **25 kod** (`_seed_withholding_codes`)
> - MAIN şubeye `is_default=true, sort_order=0` atanması; varsayılan **depo** (`warehouses` MAIN)
>   oluşturulması (`_migrate_tenant_warehouse_stock`); stok bakiye/hareket `warehouse_id` migrasyonu
> - Çok sayıda `ADD COLUMN IF NOT EXISTS` (material_master, sales_*, voucher_* …)
>
> Yani **taze bir tenant tam olarak "kullanıma hazır" hale ancak bir sonraki uygulama
> açılışında (`sync_existing_schemas` tüm şemaları gezdiğinde)** gelir. OFU dokümanındaki
> "9 birim + 1 merkez depo + 1 muhasebe şubesi + 26 stok hareket tipi ile açılıyor"
> ifadesi **sync sonrası** durumu tanımlar; saf `create_tenant` çıktısı bundan eksiktir
> (depo, kasa tipleri, tevkifat, default şube bayrağı yok). **Bu test edilmeli** (§7).

> **Muhasebe/hesap planı seed'i YOK:** `AccountingSetupService` tenant açılışında
> **çağrılmıyor** (yalnız manuel şube/banka/kasa CRUD sağlar). Yeni tenant'ta
> **hesap planı (`gl_accounts`) seed edilmez**; yalnız kasa uyarlamasındaki hesap
> numaraları için minimal satır eklenir (yine sadece sync yolunda,
> `_ensure_gl_accounts_for_kasa_adaptation_account_numbers`). `_relations.md`'deki
> "gl_account_mapping ÖLÜ / tam GL defteri yok" bulgusuyla tutarlı.

### Login'de tenant çözümleme — `LoginTenantResolutionService.resolve_tenant_for_email`
- E-posta normalize → **tüm aktif tenant'lar** döngüyle gezilir; her biri için
  `SET search_path` + `users.get_by_email` → kullanıcı varsa ve **`is_active`** ise eşleşme.
- Eşleşme **0** → `InvalidCredentialsError`; **>1** → `AmbiguousEmailTenantError`
  (global tekillik bozulmuşsa bu tetiklenebilir).
- `finally` bloğu `search_path`'i daima `public`'e döndürür.
- Maliyet: **tenant sayısıyla doğrusal** O(N) şema taraması her login'de (§6 ölçek riski).

### Runtime tenant izolasyonu (her istek)
- `X-Tenant-ID` header → `get_tenant_session` (`api/deps.py:79`): tenant aktif+şema
  pattern doğrulanır → `SET search_path TO "<schema>", public`.
- `get_current_user`: Bearer token içindeki `tenant_id` **header'daki ile eşleşmeli**
  (`api/deps.py:183-186`), yoksa `TenantAccessDeniedError` → token başka tenant'a taşınamaz.
- `verify_system_api_key`: tenant yönetim uçları için `X-System-API-Key` == `settings.SYSTEM_API_KEY`.

### Seat limiti (lisans)
- `create_tenant` `seat_limit=0` yazar. Kullanıcı oluştururken (`users.py:79`)
  `seat_limit = int(getattr(tenant,"seat_limit",999) or 999)` →
  **`0 or 999` → 999**: yani sıfır değeri Python falsy-coercion ile 999'a düşer →
  pratikte limit uygulanmaz (sınırsız gibi). **Bilinçli mi belirsiz; DOĞRULANMALI** (§6).

---

## 4. API Yüzeyi

| Metot & Yol | Kimlik | İşlev |
|---|---|---|
| `POST /api/v1/registrations` | Public | Self-servis şirket kaydı (signup); IP+UA consent'e yazılır |
| `POST /api/v1/tenants` | `X-System-API-Key` | Admin tenant oluştur |
| `GET /api/v1/tenants` | `X-System-API-Key` | Admin tenant listesi (+ kullanım istatistiği, primary user) |
| `GET /api/v1/tenants/{id}/users-overview` | `X-System-API-Key` | Tenant kullanıcı özeti |
| `PATCH /api/v1/tenants/{id}` | `X-System-API-Key` | `is_active` ve/veya `primary_user_is_superuser` güncelle |
| `GET /api/v1/tenants/current-summary` | Bearer + `X-Tenant-ID` | Oturumdaki tenant özeti |
| `POST /api/v1/auth/login` | Public | E-posta→tenant çözümle + token |
| `POST /api/v1/auth/refresh` | Public (refresh token) | Token yenile |
| `POST /api/v1/auth/forgot-password` / `validate-reset-token` / `reset-password` | Public | Şifre yenileme (tenant e-postadan çözülür) |

**`PATCH /{id}` davranışları:**
- `is_active` set edilirse → tenant + **şemadaki TÜM kullanıcılar** aynı duruma çekilir
  (`_set_all_user_status`). Pasife alınan tenant login'de görünmez (`get_active_tenants`).
- `primary_user_is_superuser` → en eski (`created_at ASC`) kullanıcının yetki bayrağı;
  superuser False yapılırsa diğer non-superuser kullanıcıların ACL'i sıfırlanır.

---

## 5. Modüller-Arası Kontratlar

### GİDEN
- **Tenant oluşturma → tüm modül tabloları yeni şemada**: `TenantBase.metadata.create_all`
  malzeme/stok/satınalma/satış/üretim/finans tüm tablolarını tek seferde kurar.
  **Sözleşme:** Her modülün modeli `TenantBase`'ten türemeli; türemezse o tablo yeni
  tenant'ta **oluşmaz** (regresyon riski — yeni tablo eklenince kontrol et).
- **Başlangıç birimleri**: 9 sistem UoM seed → Malzeme/BOM/Satış birim guard'larının
  (`assert_uom_for_material`) çalışabilmesi için zemin.
- **Merkez şube/depo**: MAIN şube her zaman; MAIN **depo** ve `is_default` bayrağı
  **yalnız sync yolunda** → stok/satınalma/satış varsayılan depo bekleyen akışlar
  taze tenant'ta (sync öncesi) eksik kalabilir.
- **accounting_setup → finans hesap planı**: **YOK** — otomatik seed edilmez (§3).
- **screen_override_route_ids / stock_multi_warehouse_enabled**: tenant düzeyi
  ayar; sırasıyla menü/ekran ve çoklu depo davranışını etkiler (Stok modülü okur).

### GELEN
- **Auth → Tenant**: login/refresh/forgot tümü `LoginTenantResolutionService` veya
  `X-Tenant-ID` ile tenant çözer; izolasyonun kapısı `get_tenant_session`.
- **Legal → Tenant/Kayıt**: `legalDocuments.ts` (frontend) onay metinleri +
  `LEGAL_DOCUMENT_VERSION`; signup'ta onaylar `registration_consents`'e damgalanır.
  Sürüm eşleşmesi (frontend `LEGAL_DOCUMENT_VERSION` ↔ backend `CONSENT_DOCUMENT_VERSION`)
  kontratı: ikisi de `2026-05-21`. Metinler "TASLAK / avukat onayı bekliyor" notlu.

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

| # | Bulgu | Kaynak | Önem |
|---|---|---|---|
| **T-1** | **Tenant şeması Alembic ile versiyonlanmıyor.** Yeni tenant tabloları `TenantBase.metadata.create_all` ile kurulur (`tenant_service.py:252`); alembic per-tenant (`-x schema_name=`) **manuel** çalıştırılır (`alembic/env.py`). Şema değişikliklerini canlı tutan tek otomatik yol açılıştaki `sync_existing_schemas`'ın elle yazılmış yüzlerce `ADD COLUMN IF NOT EXISTS` bloğudur. Bir migration yazılır ama sync'e karşılığı eklenmezse → **şema drift** (eski tenant'larda eksik kolon → 500). | `tenant_service.py:252`, `tenant_schema_sync_service.py`, `alembic/env.py` | YÜKSEK (yapısal) |
| **T-2** | **Seed asimetrisi**: `create_tenant` MAIN depo, kasa işlem tipleri (22), tevkifat kodları (25), default şube bayrağı, GL hesapları seed **etmez**; bunlar yalnız `sync_existing_schemas` (sonraki uygulama açılışı) içinde. Taze tenant ilk açılış öncesi **eksik kurulu**. | `tenant_service.py:243` vs `tenant_schema_sync_service.py:49+` | YÜKSEK |
| **T-3** | **Orphan şema riski**: `_create_schema_and_tables` ayrı bağlantıda commit edilir; sonraki `public.tenants` insert / consent başarısız olursa kaydı olmayan şema kalır (rollback şemayı geri almaz). | `tenant_service.py:79,244,249` | ORTA |
| **T-4** | **E-posta global tekilliği uygulama katmanında, eşzamanlılık koruması yok**: `GlobalUserEmailService` döngüyle tarar; iki paralel signup aynı e-postayı geçirip iki tenant'ta aynı kullanıcıyı yaratabilir → sonradan login `AmbiguousEmailTenantError` ile **kilitlenir**. DB kısıtı yok. | `global_user_email_service.py` | ORTA |
| **T-5** | **Login O(N) şema taraması**: her login tüm aktif tenant'ları gezip `SET search_path`+sorgu yapar; tenant sayısı arttıkça login yavaşlar ve DB yükü artar. | `login_tenant_resolution_service.py:21-33` | ORTA (ölçek) |
| **T-6** | **`seat_limit=0` → falsy-coercion ile 999**: `create_tenant` 0 yazar, enforcement `0 or 999` ile 999'a çevirir → lisans limiti fiilen uygulanmaz. Niyet belirsiz. | `tenant_service.py:86`, `users.py:79` | DÜŞÜK / DOĞRULANMALI |
| **T-7** | **`registration_requests` ölü yazım**: signup bu tabloya yazmaz; admin listesindeki iletişim/başvuru alanları daima boş. | `registration_service.py`, `tenant_service.py:110-129` | DÜŞÜK / DOĞRULANMALI |
| **T-8** | **Signup'ta e-posta doğrulaması atlanır** (`admin_email_verified=True`): kullanıcı doğrulanmamış e-postayla aktif hesap alır. Bilinçli tasarım olabilir; doğrulanmalı. | `registration_service.py:43`, `email_service.py` (kullanılmıyor) | BİLGİ |
| **T-9** | **Şema adı doğrulaması kritik bağımlılık**: tüm şema adları f-string ile SQL'e gömülür; güvenlik tamamen `SCHEMA_NAME_PATTERN`'a dayanır. `schema_name` üretimi `tenant_`+hex[:12] → pattern'e uyar; manuel/bozuk değer girilirse savunma sadece bu regex. | `constants.py:9`, çok sayıda servis | BİLGİ (savunma sağlam ama tek nokta) |

---

## 7. Test Girdileri & Edge Case'ler

**Pozitif / as-is:**
- Signup tam onaylı → tenant + 9 UoM + MAIN şube + 1 admin oluşmalı; 3 consent satırı
  (terms/kvkk_notice/marketing) yazılmalı, `document_version=2026-05-21`.
- Signup sonrası **aynı e-posta + şifre ile login** → doğru tenant çözülmeli, token'ın
  `tenant_id`'si o tenant olmalı.
- Admin `POST /tenants` (`X-System-API-Key`) → admin **superuser=True** ile gelmeli
  (signup'tan farkı: signup'ta False).

**Negatif / edge:**
- **Mükerrer kayıt**: aynı e-posta (farklı büyük/küçük harf, baş/son boşluk) ile ikinci
  signup → `DuplicateRecordError` (normalize sonrası çakışma). Test farklı casing ile.
- **Eksik onam**: `accepted_terms=false` veya `accepted_kvkk_notice=false` → 422/ValueError,
  tenant **oluşmamalı**, hiç consent yazılmamalı.
- **Zayıf şifre**: politikayı geçmeyen şifre → reddedilmeli.
- **Seed eksikliği probu (T-2)**: `create_tenant` çağrısının HEMEN ardından (uygulama
  yeniden başlamadan) yeni şemada `warehouses`, `cash_transaction_types`,
  `withholding_code_settings` boş mu? Boşsa T-2 doğrulanmış olur; mal kabul/kasa
  akışları sync öncesi kırılır mı test et.
- **Çapraz-tenant erişim**: A tenant'ının token'ı + B tenant'ının `X-Tenant-ID`'si →
  `get_current_user` token/header tenant_id uyuşmazlığından `TenantAccessDeniedError` (403).
- **Çapraz-tenant veri sızıntısı**: A'nın `X-Tenant-ID`'siyle istek → yalnız A şemasının
  verisi dönmeli (yanlış search_path = sızıntı). Her modülde tekrarlanabilir negatif.
- **Ambiguous e-posta**: (T-4 tetiklenmişse) aynı e-posta iki aktif tenant'ta → login
  `AmbiguousEmailTenantError`. Manuel kurguyla test edilebilir.
- **Pasif tenant**: `PATCH is_active=false` → login `InvalidCredentialsError`
  (`get_active_tenants` dışı); tüm kullanıcılar da pasifleşmeli.
- **Şema oluşmazsa / orphan (T-3)**: tenant insert'i bozulduğunda (örn. slug yarışı zor;
  api_key çakışması) şemanın yetim kalıp kalmadığı kontrol edilmeli.
- **Geçersiz X-Tenant-ID**: bozuk UUID → `TenantNotFoundError`; var olmayan/pasif tenant → 404/403.

---

## 8. Kaynak Dosyalar

**Backend — servisler:**
- `ERP-Backend/backend/app/services/tenant_service.py` — çekirdek (create_tenant, şema+tablo, admin user, seat, override)
- `ERP-Backend/backend/app/services/registration_service.py` — signup + consent kaydı
- `ERP-Backend/backend/app/services/tenant_schema_sync_service.py` — açılış şema senkron + tüm gecikmeli seed (kasa/tevkifat/depo/kolonlar)
- `ERP-Backend/backend/app/services/login_tenant_resolution_service.py` — e-posta→tenant
- `ERP-Backend/backend/app/services/global_user_email_service.py` — global e-posta tekilliği
- `ERP-Backend/backend/app/services/email_service.py` — SMTP (signup'ta KULLANILMIYOR; doğrulama/şifre maili)
- `ERP-Backend/backend/app/services/accounting_setup_service.py` — şube/banka/kasa CRUD (tenant açılışında çağrılmıyor)
- `ERP-Backend/backend/app/core/system_uoms.py` — 9 sistem ölçü birimi seed

**Backend — API / model / şema / altyapı:**
- `ERP-Backend/backend/app/api/v1/tenants.py`, `registrations.py`, `auth.py`
- `ERP-Backend/backend/app/api/deps.py` — get_tenant_session, get_current_user, verify_system_api_key
- `ERP-Backend/backend/app/models/tenant.py`, `registration.py`, `registration_consent.py`
- `ERP-Backend/backend/app/schemas/tenant.py`, `registration.py`
- `ERP-Backend/backend/app/repositories/tenant_repository.py`, `registration_repository.py`
- `ERP-Backend/backend/app/core/constants.py` — SCHEMA_NAME_PATTERN, normalize_email, generate_slug
- `ERP-Backend/backend/app/db/base.py` — Base / TenantBase ayrımı
- `ERP-Backend/backend/app/main.py` — lifespan (create_all + sync_existing_schemas)
- `ERP-Backend/backend/alembic/env.py` — public + per-tenant migration modu (manuel)

**Frontend:**
- `ERP-Frontend/src/features/tenant/services/tenantApi.ts` — current-summary
- `ERP-Frontend/src/features/legal/legalDocuments.ts` — onay metinleri + LEGAL_DOCUMENT_VERSION
- `ERP-Frontend/src/features/legal/LegalDocumentView.tsx`

**QA referans:**
- `docs/qa/knowledge/_relations.md` (§0 mimari ortak zemin, multi-tenant)
- `docs/qa/sistem-zayif-yonler.md`, `docs/qa/ofu-tekstil-uctan-uca-analiz.md` (sıfırdan tenant senaryosu, satır 59)
