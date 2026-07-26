# QA Bilgi Tabanı — Kimlik & Yetki & Güvenlik (Auth / Security)

> Bu dosya Run ERP'nin kimlik doğrulama (authentication), kullanıcı yönetimi,
> rol/yetki (authorization) ve hesap güvenliği politikalarını koddan-doğrulanmış
> biçimde özetler. **EN KRİTİK SONUÇ baştan:** yetkilendirme (kim neyi yapabilir)
> backend'de **route/işlem düzeyinde zorlanmıyor**; yalnızca *kimlik doğrulama +
> tenant eşleşmesi* zorlanıyor. Rol/menü yetki sistemi tamamen **ölü meta** (boş
> `required`, `isPathAllowed → true`). Detay için 3. ve 6. bölüm. Emin olunmayanlar
> **DOĞRULANMALI** etiketli.

---

## 1. Genel Bakış

Dört ayrı ama bağlantılı alan var:

| Alan | Ne yapar | Durum |
|---|---|---|
| **Authentication (kimlik)** | E-posta+şifre login → JWT access+refresh token. Her korumalı istekte `Bearer` token + `X-Tenant-ID` header doğrulanır. | ✅ Çalışıyor, gerçek zorlanıyor |
| **Kullanıcı yönetimi** | Tenant içi alt kullanıcı oluşturma (ana yönetici/süper kullanıcı), kendi profili (`/me`), UI düzeni, favoriler, notlar, görevler. | ✅ Var |
| **Authorization (rol/yetki & navigasyon)** | Menü kataloğu (`navigation_catalog`) + kullanıcı `permissions` (kod adı `row_acl`) alanı. | ⚠️ **ÖLÜ** — hiçbir yerde yetki süzmesi/kontrolü yapılmıyor |
| **Hesap güvenliği** | Şifre değiştirme, şifre sıfırlama (e-posta kodu), e-posta doğrulama, e-posta değiştirme, `must_change_password` zorlaması. | ✅ Var |

İki seviyeli erişim modeli:
- **Tenant-içi kullanıcı**: JWT ile kimlik. Roller: `is_primary_admin` (kayıtla açılan ana yönetici), `is_superuser`, normal kullanıcı. Bu roller **yalnızca** kullanıcı-yönetimi uçlarında kontrol edilir.
- **Platform/sistem seviyesi**: `X-System-API-Key` header'lı uçlar (tenant oluşturma, admin tabloları). Kullanıcı JWT'siyle değil, ortam değişkenindeki paylaşılan anahtarla korunur.

---

## 2. Veri Modeli

### `User` (her tenant şemasında ayrı tablo — `app/models/user.py`)
Tablo `users`; **tenant'a global değil, şemaya bağlı** — kullanıcı kaydı ilgili tenant şemasında durur. `tenant_id` kolonu YOK (schema-per-tenant; bkz. `_relations.md` §0).

| Alan | Tip | Not |
|---|---|---|
| `id` | UUID PK | |
| `email` | String(255), **unique (şema içinde)**, index | Tenant şemasında benzersiz; global benzersizlik ayrı serviste (`GlobalUserEmailService`) |
| `hashed_password` | String(255) | bcrypt (rounds=12) |
| `full_name` | String(255) | |
| `is_active` | bool (default true) | Pasif kullanıcı login edemez |
| `is_superuser` | bool (default false) | "yönetici" yetkisi (yalnız user/admin uçlarında okunur) |
| `is_primary_admin` | bool (default false) | Kayıtla açılan **ana yönetici**; her tenant'ta 1 tane |
| `row_acl` | JSONB, **DB kolon adı `permissions`**, default `[]` | **Hiçbir yerde yetki için okunmuyor** (ölü alan) |
| `must_change_password` | bool | True ise login sonrası sadece şifre değiştirebilir |
| `email_verified` | bool (default false) | False ise (ve must_change yoksa) sadece doğrulama uçlarına erişebilir |
| `email_verification_token` / `_sent_at` | String(64) / datetime | 6 haneli kod + zaman damgası |
| `email_change_new_email` / `_token` / `_sent_at` | | E-posta değiştirme akışı bekleyen veri |
| `password_reset_token` / `_sent_at` | | Şifre sıfırlama kodu + zaman |
| `ui_layout` / `notes` / `tasks` | JSONB | Kullanıcı kişiselleştirme (favoriler `ui_layout.favorite_route_ids`) |

> **Kritik isim tuzağı:** model alanı `row_acl` Python tarafında, ama DB kolonu `permissions`. İsmi "satır ACL"/"izinler" çağrıştırsa da **hiçbir authorization mantığı bu alanı tüketmiyor.** Kullanıcı oluştururken hep `row_acl=[]` set ediliyor (`users.py:96`).

### Navigasyon kataloğu (`app/core/navigation_catalog.py`)
`CatalogRouteItem` dataclass listesi (~80 rota). Her item'da `required: tuple[str,...]` ve `required_any` alanları **var ama TÜM rotalarda `required=()` ve `required_any=None`**. Dosya başlığı bunu açıkça yazıyor: *"(`required` / `required_any` boş meta; süzme yok)"*. Yani katalog yalnızca menü/sidebar/quick-action **görsel** meta verisi taşıyor; yetki haritası değil. `get_navigation_catalog()` yorumu: *"yalnızca rota listesi (kullanıcı izin ataması yok)"*.

### Tenant ilişkisi
- `User` tenant **şemasına** bağlı (tablo o şemada). Tenant kaydı (`Tenant`, public şemada) `schema_name`, `is_active`, `seat_limit`, `stock_multi_warehouse_enabled` taşır.
- Login'de e-posta → tenant çözümlemesi tüm aktif tenant şemaları taranarak yapılır (bkz. §3).

---

## 3. İş Kuralları & Doğrulamalar

### 3.1 Login akışı (`api/v1/auth.py::login` + `auth_service.py::login`)
1. `LoginTenantResolutionService.resolve_tenant_for_email(email)`: **tüm aktif tenant'lar** üzerinde döner, her birinin şemasına `SET search_path` yapıp o şemada bu e-postaya sahip **aktif** kullanıcı arar.
   - Eşleşme yoksa → `InvalidCredentialsError`.
   - **Birden çok tenant'ta aynı e-posta aktifse** → `AmbiguousEmailTenantError` (login engellenir).
   - `finally` ile `search_path` public'e geri alınır.
2. Çözülen tenant şemasına search_path set edilir; `schema_name` `SCHEMA_NAME_PATTERN` regex'iyle doğrulanır (SQL enjeksiyon koruması — şema adı interpolasyonu f-string ile yapıldığı için pattern kritik).
3. `AuthService.login`: e-posta normalize edilir, `verify_password` (bcrypt) + `is_active` kontrolü. Başarısızsa hepsi tek tip `InvalidCredentialsError` (kullanıcı var/yok ayrımı sızdırmaz).
4. JWT payload: `{sub: user.id, tenant_id, email}`. Access + refresh üretilir; yanıtta `must_change_password` ve `email_verified` döner.

### 3.2 JWT üretim/doğrulama (`app/core/security.py`)
- Algoritma `HS256` (varsayılan), `JWT_SECRET_KEY` ortam değişkeninden (config'de **zorunlu, default yok**).
- Access süresi `ACCESS_TOKEN_EXPIRE_MINUTES=120` (2 saat), refresh `REFRESH_TOKEN_EXPIRE_DAYS=7`.
- Token tipleri payload'da `type: "access" | "refresh"` ile ayrılır; yanlış tip reddedilir.
- `get_current_user` (`api/deps.py`) doğrulama zinciri:
  1. `Bearer` token decode (`ExpiredSignatureError → TokenExpiredError`, diğer JWT hatası → `TokenInvalidError`).
  2. `type != "access"` → reddet.
  3. **Token `tenant_id` == header `X-Tenant-ID`** olmalı (`get_tenant_session` header'dan `request.state.tenant_id` set eder). Uyuşmazlık → `TenantAccessDeniedError`. (Çapraz-tenant token kullanımına ana savunma.)
  4. `sub` UUID → kullanıcı şemadan `session.get(User, id)`; yok/pasif → `InvalidCredentialsError`.
  5. **Token `email` == DB `email`** (normalize) olmalı, yoksa `TokenInvalidError` (e-posta değişince eski token geçersiz).
  6. `must_change_password` ise yalnız `/users/me` + `/users/me/change-password` izinli; değilse `ForbiddenError`.
  7. `email_verified=False` (ve must_change yoksa) ise yalnız e-posta doğrulama uçları izinli.
- **Refresh** (`auth_service.refresh`): refresh token decode → tenant `TenantRepository`'den çözülür (token'daki `tenant_id`), şema set edilir, kullanıcı + e-posta eşleşmesi tekrar kontrol edilir, yeni token çifti döner.

### 3.2b Oturum sertleştirme — YENİ 2026-07 (tenant JWT Aşama 1–5, `docs/guvenlik/jwt-mimari-gelistirme.md`)
> Tümü **geriye tam uyumlu**: yeni claim'ler eski token'larda yoksa ilgili kontrol atlanır → deploy'da zorunlu re-login YOK (244+ test yeşil, güvenlik checklist C).
- **`token_version` (tv) claim** (`deps.py:221`): `if token_tv is not None and token_tv != user.token_version → reddet`. `_bump_token_version` (şifre değişimi / "tüm oturumları kapat") kullanıcının tüm token'larını topluca iptal eder. **Geçiş notu:** deploy öncesi üretilmiş (tv'siz) token'lar bu iptalden **muaf** — doğal süreleri dolana dek geçerli (access TTL kısa → pencere dar).
- **jti + Redis denylist:** her token benzersiz `jti` taşır; `logout` jti'yi Redis denylist'e yazar (tekil token iptali). Redis erişilemezse `logout` sessiz geçer (`auth_service.py:163`).
- **Refresh rotation + reuse tespiti:** her refresh yeni çift üretir + eski refresh'i geçersiz kılar; kullanılmış bir refresh yeniden gelirse **reuse** olarak işaretlenip zincir iptal edilir (çalınmış token savunması).
- **HttpOnly refresh cookie:** refresh cookie olarak taşınır; `COOKIE_SECURE=true` (prod HTTPS) — **deploy-kritik** varsayılan.
- **DATA_ENCRYPTION_KEY ayrımı (M4, `app/core/encryption.py`):** şifreli sırlar (e-Belge entegratör `api_key_enc`/`password_enc`, admin TOTP) artık JWT'den ayrı `DATA_ENCRYPTION_KEY` ile şifrelenir. `MultiFernet([DATA-türevli, JWT-türevli])` — **eski JWT-şifreli değerler fallback ile çözülür**, deploy'da kesinti yok. `DATA_ENCRYPTION_KEY` boşsa eski davranış (yalnız JWT). JWT_SECRET_KEY rotasyonundan **önce** `app.scripts.reencrypt_secrets` çalıştırılmalı (idempotent; çözülemeyen kaydı asla üzerine yazmaz). Reencrypt deploy için gerekli değil, yalnız JWT rotasyonu öncesi.

### 3.2c Login kilit & abuse throttle — YENİ 2026-07 (`login_rate_limiter.py`, Redis)
- **Progresif kilit (N2):** aynı `{schema}:{email}` için 30 dk pencerede hatalı denemeler — **3.→60 sn**, **6.→5 dk**, **10.→kalıcı** (DB `is_locked=True` + `must_change_password=True`; yalnız admin `unlock` açar). Başarılı giriş sayacı sıfırlar. Kilit anahtarı şema-bazlı → çapraz-tenant sızıntısı yok.
- **Signup IP throttle (M1):** public kayıtta aynı IP'den 3'ten fazla kayıt → 429 (`X-Real-IP`). IP login limiti (`rl:ip:{ip}`) global 10/dk — paylaşımlı NAT arkasında meşru kullanıcı erken takılabilir (**DOĞRULANMALI**).
- **Yan etki:** parolasını 10 kez yanlış giren meşru kullanıcı kalıcı kilitlenir → admin müdahalesi gerekir (kabul edilebilir, dokümante).

### 3.3 Şifre politikası
- `validate_password_strength` (`security.py`): regex — en az 1 küçük, 1 büyük, 1 rakam, 1 özel karakter, uzunluk 8–128.
- **Uygulandığı yerler:** şifre değiştirme (`user_service.change_password`), şifre sıfırlama (`security_service.reset_password`).
- **DİKKAT — login'de uygulanmıyor:** `LoginRequest` yalnızca `min/max_length` kontrol eder (karmaşıklık değil — login zaten mevcut hash'e karşı doğruladığı için tasarımsal). Ama **alt kullanıcı oluşturmada** (`users.py::create_tenant_user`) `body.password` için **karmaşıklık doğrulaması ÇAĞRILMIYOR** — yalnız `TenantUserCreate` şemasının kısıtları (DOĞRULANMALI: şema dosyası okunmadı; karmaşıklık şemada yoksa zayıf şifre kabul edilir).
- `change_password`: mevcut şifre doğru olmalı (`verify_password`), sonra yeni şifre karmaşıklık + hash; `must_change_password=False`.
- Sıfırlama token'ı / e-posta kodu: `secrets.randbelow` ile **6 haneli sayısal** kod (`100000–999999`), 15 dk geçerli. Tek kullanımlık (başarıda null'lanır).

### 3.4 Şifre sıfırlama / e-posta doğrulama akışı
- `forgot-password`: e-posta → tenant şeması çözülür → kod e-postayla gönderilir. **Kullanıcı varlığını sızdırmaz**: `InvalidCredentialsError`/`AmbiguousEmailTenantError` sessizce yutulur, yanıt hep "kayıtlıysa gönderildi".
- `validate-reset-token` / `reset-password`: e-postadan tenant çözülür, kod + süre kontrol edilir.
- E-posta doğrulama/değiştirme: `/users/me/...` uçları, `get_current_user` arkasında (kimlikli).

### 3.5 Yetki kontrolü — **EN KRİTİK BÖLÜM**
**Backend'de iş-işlemi düzeyinde rol/yetki kontrolü YOK.** Sadece üç kapı var:

| Kapı | Nerede | Neyi korur |
|---|---|---|
| `get_current_user` | tüm korumalı uçlar | Yalnız **kimlik + tenant eşleşmesi** (yetki DEĞİL) |
| `require_tenant_user_manager` | `users.py` (kullanıcı listele/oluştur) | `is_superuser` **veya** `is_primary_admin` |
| `require_superuser` | (tanımlı, kullanımı sınırlı) | `is_superuser` |
| `verify_system_api_key` | `admin.py`, `admin_tables.py`, `tenants.py`, `authorization.py::system-catalog` | Platform anahtarı (kullanıcı rolü değil) |

**Sonuç:** 41 v1 router'ından 67 yerde `get_current_user` kullanılıyor; iş modülleri (satış, stok, satınalma, üretim, finans, malzeme, BOM, cari…) **hiçbir rol guard'ı taşımıyor** — örn. `sales_orders.py`'de `require_superuser`/`require_tenant_user_manager` **0 kez** geçiyor. Yani **geçerli token + doğru `X-Tenant-ID`'ye sahip HERHANGİ bir aktif tenant kullanıcısı, o tenant'taki TÜM iş işlemlerini** (sipariş oluştur/sil, fatura kes, stok hareketi, finans fişi…) yapabilir. Tek istisnalar: alt kullanıcı yönetimi (ana yönetici/süper kullanıcı şartı) ve platform-seviyesi sistem anahtarı uçları.

**Frontend tarafı:** `navigationCatalog.ts::isPathAllowed(pathname, routes)` → gövdesi `void; return true;` — **her path herkese açık.** `getEffectiveRoutes` `screen_override_route_ids` ile süzebilir ama `/catalog` ucu bunu **her zaman boş** döndürür (`screen_override_route_ids=None`; "tenant ekran kısıtı / rol menü süzme kullanılmıyor"). Yani menü gizleme bile **rol bazlı değil**; katalog tüm rotaları döner. Next.js **middleware yok** (edge route koruması yok) — koruma yalnızca `(dashboard)` layout'unun token varlığı kontrolüne dayanır (DOĞRULANMALI: layout token-redirect davranışı). 

**Özetle yetki şu an: yalnız "giriş yapmış mı + doğru tenant mı".** "Kim ne yapabilir" granülaritesi **ne backend'de ne frontend'de** mevcut değil.

---

## 4. API Yüzeyi

### Auth (`/api/v1/auth`, kimliksiz)
| Metot | Yol | Açıklama |
|---|---|---|
| POST | `/login` | E-posta+şifre → token çifti. Tenant e-postadan çözülür. |
| POST | `/refresh` | Refresh token → yeni çift. |
| POST | `/forgot-password` | Sıfırlama kodu gönder (varlık sızdırmaz). |
| POST | `/validate-reset-token` | Kod doğrula. |
| POST | `/reset-password` | Kod + yeni şifre. |

### Kullanıcı (`/api/v1/users`)
| Metot | Yol | Koruma |
|---|---|---|
| GET | `/me` | `get_current_user` |
| GET | `` (liste) | `require_tenant_user_manager` |
| POST | `` (alt kullanıcı oluştur) | `require_tenant_user_manager` + seat_limit + global e-posta benzersizlik |
| PATCH | `/me/ui-layout` | kimlikli |
| GET/PUT | `/me/favorites` | kimlikli (yalnız katalogdaki id'ler kabul) |
| POST | `/me/change-password` | kimlikli |
| POST | `/me/send-email-verification`, `/me/verify-email` | kimlikli |
| POST | `/me/email-change/send-verification`, `/me/email-change/confirm` | kimlikli |
| GET/PUT | `/me/notes`, `/me/tasks` | kimlikli |

### Authorization (`/api/v1/authorization`)
| Metot | Yol | Koruma | Not |
|---|---|---|---|
| GET | `/catalog` | `get_current_user` | Tüm rotalar; rol süzmesi yok |
| GET | `/system-catalog` | `verify_system_api_key` | Sistem aracı için |

### Platform (sistem anahtarı ile)
`admin.py`, `admin_tables.py`, `tenants.py` → `verify_system_api_key` (`X-System-API-Key`).

---

## 5. Modüller-Arası Kontratlar

### GİDEN (auth/security → diğerleri)
- **Her korumalı endpoint** `Depends(get_current_user)` (kimlik) + çoğu `Depends(get_tenant_session)` (search_path) zincirine bağlanır. İş servisleri `request.state.tenant_id` / `schema_name`'i `get_tenant_uuid` üzerinden alır (`api/deps.py` servis fabrikaları: `get_stock_service`, `get_production_service`…).
- **Yetki kontratı YOK:** İş modüllerine "bu kullanıcı bu işlemi yapabilir mi" diye bir guard akmıyor. Tek akan kontrat: *kimlik + tenant izolasyonu*.
- `favorites`/`ui_layout`: navigasyon kataloğundaki geçerli rota id'leriyle çapraz-doğrulanır (`get_all_route_ids`).

### GELEN (diğerleri → auth/security)
- **Tenant (schema) çözümleme**: `get_tenant_session` `X-Tenant-ID` header → `Tenant` (public) → `schema_name` regex doğrulama → `SET search_path`. Tüm iş modüllerinin izolasyon temeli budur (bkz. `_relations.md` §0 multi-tenant).
- **Kullanıcı-tenant eşleşmesi**: token `tenant_id` ile header `X-Tenant-ID` eşleşmeli (`get_current_user` adım 3). Bu, çalıntı/yanlış token'ın başka tenant'a uygulanmasını engeller.
- **Tenant oluşturma → ana yönetici**: `tenant_service` yeni tenant şemasına `is_primary_admin=True, is_superuser=True` ana kullanıcıyı SQL ile ekler (`tenant_service.py:282`).
- **Global e-posta benzersizliği**: alt kullanıcı oluşturmada `GlobalUserEmailService.assert_email_unique_globally` — aynı e-postanın iki tenant'ta olmasını engellemeye çalışır (login ambiguity'yi önlemek için).

---

## 6. Bilinen Zayıf Noktalar / Açık Bulgular

| # | Bulgu | Kaynak | Önem |
|---|---|---|---|
| **AS-1** | **Granüler yetkilendirme yok.** Geçerli token + doğru tenant olan her kullanıcı tüm iş işlemlerini yapabilir. Rol/menü yetki altyapısı (`required`, `row_acl`/`permissions`, `screen_override_route_ids`) tamamen ölü meta. | `navigation_catalog.py` (boş `required`), `authorization.py:61`, `navigationCatalog.ts:201 isPathAllowed→true`, iş router'larında 0 rol guard'ı | **KRİTİK** |
| **AS-2** | **Ölü `permissions` (row_acl) alanı.** DB'de tutuluyor, hep `[]`, hiçbir kontrolde okunmuyor — "yetki var" sanılmasına yol açan tuzak. | `models/user.py:30`, `users.py:96` | Yüksek (yanıltıcı) |
| **AS-3** | **Login form kimlik URL sızıntısı (ön yüz).** Form native GET submit'e düşerse `email`/`password` URL query string'ine sızabilir (`/login?email=...&password=...`). `onSubmit preventDefault` güvencesi gözden geçirilmeli. | `docs/qa/satis-test-analiz-2026-06-22.md:130`, P2 listesi:149 | Orta |
| **AS-4** | **Frontend rota koruması yok.** `isPathAllowed` her zaman true; Next.js middleware yok → URL doğrudan açılırsa ekran render olur, koruma yalnız API çağrısının token istemesine dayanır. | `navigationCatalog.ts:201` | Orta |
| **AS-5** | **Tenant şema adı f-string ile SET search_path'e gömülüyor.** SQL enjeksiyonu yalnız `SCHEMA_NAME_PATTERN` regex'iyle engelleniyor — pattern'in sağlamlığı tüm tenant izolasyonunun tek savunması. | `auth.py:38,54`, `deps.py:101`, `login_tenant_resolution_service.py:29` | Orta (pattern doğruysa OK; DOĞRULANMALI: regex içeriği) |
| **AS-6** | **Login tenant çözümü O(tüm aktif tenant) tarama.** Her login'de tüm tenant şemalarında kullanıcı arar → tenant sayısı arttıkça yavaşlar + zamanlama yan-kanalı (DOĞRULANMALI). | `login_tenant_resolution_service.py:19-41` | Düşük/Orta |
| **AS-7** | **Alt kullanıcı şifresinde karmaşıklık doğrulaması belirsiz.** `create_tenant_user` `validate_password_strength` çağırmıyor; yalnız şema kısıtı geçerli. | `users.py:89-100` — DOĞRULANMALI (`schemas/user.py::TenantUserCreate`) | Düşük |

> **Net cevap (görevdeki kritik soru):** Yetkilendirme **backend route düzeyinde ZORLANMIYOR.** Backend yalnızca *kimlik doğrulama + tenant eşleşmesi* zorlar. Kullanıcı/admin yönetimi haricinde **hiçbir iş işleminde** rol/izin kontrolü yoktur. Frontend tarafı da rol bazlı menü gizleme **yapmıyor** (katalog herkese tüm rotaları döner, `isPathAllowed` daima true). Yani "menü gizleme bile yok"; durum salt-kimlik (authenticated = full access within tenant).

---

## 7. Test Girdileri & Edge Case'ler

**Kimlik / token:**
- Geçersiz / bozuk / süresi geçmiş access token → 401 (`TokenInvalidError`/`TokenExpiredError`).
- `type:"refresh"` token'ı access olarak kullanma → reddedilmeli.
- Refresh token'ı access olarak vs. tersi karıştırma.
- Token `email`'i değiştirilmiş/eski (kullanıcı e-posta değiştirdi) → `TokenInvalidError`.
- Pasif (`is_active=False`) kullanıcı token'ı → `InvalidCredentialsError`.

**Çapraz-tenant (en kritik izolasyon testi):**
- A tenant'ının geçerli token'ı + B tenant'ının `X-Tenant-ID` header'ı → `TenantAccessDeniedError` beklenir (get_current_user adım 3).
- Geçerli token, **geçersiz/silinmiş/pasif** `X-Tenant-ID` → `TenantNotFoundError`.
- `X-Tenant-ID` UUID değil → `TenantNotFoundError`.
- Şema adı enjeksiyon denemesi (tenant kaydı manipüle edilirse) → `SCHEMA_NAME_PATTERN` reddetmeli (`TenantAccessDeniedError`).

**Yetki (AS-1 doğrulama — negatif):**
- **Normal kullanıcı** (is_superuser=False, is_primary_admin=False) token'ıyla doğrudan API'den: satış siparişi oluştur/sil, stok hareketi, finans fişi, fatura kes → **hepsi 200/başarı dönerse AS-1 doğrulanmış olur** (beklenen: izin reddi yok).
- Aynı kullanıcı `POST /users` (alt kullanıcı oluştur) → **403** beklenir (tek gerçek guard).
- Sistem anahtarsız `admin.py`/`tenants.py` ucu → 401/403.

**Şifre kuralları:**
- 8 karakterden kısa / büyük harfsiz / rakamsız / özel karaktersiz şifre ile change-password & reset-password → reddedilmeli.
- change-password'da yanlış mevcut şifre → `ForbiddenError`.
- `must_change_password=True` kullanıcı, şifre değiştirmeden başka uca gider → 403.
- `email_verified=False` kullanıcı (must_change yok) iş ucuna gider → 403.

**Sıfırlama / doğrulama akışı:**
- Süresi geçmiş (15dk+) kod → reddedilmeli.
- Yanlış 6 haneli kod → reddedilmeli.
- `forgot-password` ile var olmayan e-posta → **aynı** "kayıtlıysa gönderildi" yanıtı (enumeration testi).
- Aynı e-postanın iki aktif tenant'ta olması → login `AmbiguousEmailTenantError` (varlık: global e-posta benzersizliği bunu önlemeli; bypass denenebilir).

**Kullanıcı yönetimi:**
- Seat limit dolu iken aktif kullanıcı oluştur → 409.
- Aynı e-posta aynı şemada tekrar → `DuplicateRecordError`.
- Favori/UI layout'a katalogda olmayan rota id'i → sessizce atılmalı (kabul edilmemeli).

---

## 8. Kaynak Dosyalar

**Backend — API:**
- `ERP-Backend/backend/app/api/v1/auth.py` — login/refresh/forgot/reset uçları, tenant çözüm + search_path
- `ERP-Backend/backend/app/api/v1/users.py` — /me, alt kullanıcı oluşturma, profil/güvenlik uçları
- `ERP-Backend/backend/app/api/v1/authorization.py` — navigasyon kataloğu uçları (rol süzmesi YOK)
- `ERP-Backend/backend/app/api/deps.py` — **get_current_user, get_tenant_session, require_superuser, require_tenant_user_manager, verify_system_api_key** (yetki kapılarının tamamı burada)

**Backend — Servisler:**
- `ERP-Backend/backend/app/services/auth_service.py` — login/refresh, token üretimi, e-posta eşleşme
- `ERP-Backend/backend/app/services/login_tenant_resolution_service.py` — e-postadan tenant tarama
- `ERP-Backend/backend/app/services/security_service.py` — şifre sıfırlama, e-posta doğrulama/değiştirme
- `ERP-Backend/backend/app/services/user_service.py` — change_password, favoriler, notlar, ui_layout
- `ERP-Backend/backend/app/services/global_user_email_service.py` — global e-posta benzersizliği
- `ERP-Backend/backend/app/services/tenant_service.py` — tenant + ana yönetici (is_primary_admin) oluşturma

**Backend — Core / Model:**
- `ERP-Backend/backend/app/core/security.py` — bcrypt hash, JWT encode/decode, şifre karmaşıklık regex
- `ERP-Backend/backend/app/core/navigation_catalog.py` — rota kataloğu (boş `required`/`required_any`)
- `ERP-Backend/backend/app/core/config.py` — JWT_SECRET_KEY, SYSTEM_API_KEY, token süreleri
- `ERP-Backend/backend/app/models/user.py` — User modeli (`row_acl`/`permissions` ölü alan)
- `ERP-Backend/backend/app/schemas/auth.py` — LoginRequest, TokenResponse

**Frontend:**
- `ERP-Frontend/src/features/auth/store/authStore.ts` — token/localStorage, hydrate, logout
- `ERP-Frontend/src/features/auth/services/authApi.ts` — login/refresh/signup çağrıları
- `ERP-Frontend/src/services/api.ts` — Authorization + X-Tenant-ID interceptor, 401→silent refresh
- `ERP-Frontend/src/features/authorization/navigationCatalog.ts` — **isPathAllowed → true** (rota koruması yok)
- `ERP-Frontend/src/features/authorization/store/authorizationStore.ts` — katalog yükleme
- `ERP-Frontend/src/features/security/components/PasswordResetFlow.tsx`, `OtpCodeInput.tsx` — sıfırlama UI
- `ERP-Frontend/src/app/(dashboard)/dashboard/security/page.tsx`, `.../change-password/page.tsx` — güvenlik ekranları

**QA referansları:**
- `docs/qa/satis-test-analiz-2026-06-22.md` (login URL kimlik sızıntısı: §4 / P2)
- `docs/qa/sistem-zayif-yonler.md` (genel yapısal açıklar)
- `docs/qa/knowledge/_relations.md` §0 (multi-tenant, schema-per-tenant temel)
