# Run ERP — Canlıya Çıkış Öncesi Güvenlik Denetimi

> **Amaç:** Bu doküman, canlı (production) ortama geçmeden önce kapatılması gereken
> güvenlik açıklarını ve sertleştirme (hardening) adımlarını listeler.
> Her bulgu için: **basit anlatım**, **teknik detay**, **nerede (dosya)**,
> **kritiklik + neden**, **nasıl çözerim** ve **neyi araştırmalıyım** bölümleri var.
>
> Hazırlanma tarihi: 2026-07-16 · Denetlenen dal: `feat/satis-e-fatura-takibi`
> Kapsam: statik kod incelemesi (backend FastAPI + frontend Next.js + docker/nginx).
> **Not:** Bu statik bir incelemedir; canlı sızma testi (pentest) yerine geçmez.

---

## Nasıl kullanmalı?

1. Önce **KRİTİK** ve **YÜKSEK** bulguları kapat — bunlar deploy engelleyici (blocker).
2. Sonra **ORTA** bulguları planla.
3. **DÜŞÜK** ve **Genel Sertleştirme**'yi ilk aydan sonraki iyileştirme turuna al.
4. Her maddeyi kapatınca `[ ]` → `[x]` yap ve altına "kim/ne zaman/nasıl doğrulandı" notu düş.

### Kritiklik seviyeleri ne demek?

| Seviye | Anlamı | Ne zaman düzeltilmeli |
|--------|--------|-----------------------|
| 🔴 **KRİTİK** | Tek başına tüm sistemin/tüm müşterilerin ele geçirilmesine yol açar | Deploy'dan **önce** — pazarlıksız |
| 🟠 **YÜKSEK** | Bir hesabın/verinin ele geçirilmesi veya servis kesintisi | Deploy'dan önce |
| 🟡 **ORTA** | Belirli koşullarda istismar edilebilir, etki sınırlı | İlk 2–4 hafta içinde |
| 🔵 **DÜŞÜK** | Zor istismar edilir veya etkisi küçük | Fırsat buldukça |

---

## Özet Tablo

| # | Bulgu | Seviye | Durum |
|---|-------|--------|-------|
| C1 | Master `SYSTEM_API_KEY` tarayıcıya iniyor + tek paylaşılan sır | 🔴 KRİTİK | [ ] |
| H1 | Login'de brute-force/hesap kilitleme yok (rate-limit config'i ölü) | 🟠 YÜKSEK | [ ] |
| H2 | 6 haneli sıfırlama/doğrulama kodları kaba kuvvete açık | 🟠 YÜKSEK | [ ] |
| H3 | Backend/PostgreSQL/Redis doğrudan host'a açık (nginx bypass) | 🟠 YÜKSEK | [ ] |
| H4 | Tenant içi rol/yetki ayrımı yok (yetki modeli uygulanmamış) | 🟠 YÜKSEK | [ ] |
| M1 | Kimlik doğrulamasız public kayıt her seferinde DB şeması yaratıyor | 🟡 ORTA | [ ] |
| M2 | Token'lar `localStorage`'da + sunucu tarafı iptal yok | 🟡 ORTA | [ ] |
| M3 | `/docs`, `/redoc`, `/openapi.json` prod'da açık | 🟡 ORTA | [ ] |
| M4 | Şifreleme anahtarı JWT sırrından türetiliyor (bağımlılık) | 🟡 ORTA | [ ] |
| M5 | Sır yönetimi: gerçek sırlar `.env`'de, döndürme/lock yok | 🟡 ORTA | [ ] |
| M6 | TLS/HSTS yok (doğrula) + CSP `unsafe-inline` | 🟡 ORTA | [ ] |
| L1 | Sabit-zamanlı olmayan sır karşılaştırması | 🔵 DÜŞÜK | [ ] |
| L2 | Yazdırma (print) HTML enjeksiyonu | 🔵 DÜŞÜK | [ ] |
| L3 | e-Belge base_url üzerinden yetkili SSRF | 🔵 DÜŞÜK | [ ] |
| L4 | Güvenlik olay logu / denetim izi yok | 🔵 DÜŞÜK | [ ] |
| L5 | Bağımlılıklar sabitlenmemiş (lock/hash yok) | 🔵 DÜŞÜK | [ ] |
| L6 | Ölü kod: `TenantMiddleware` kayıtlı değil | 🔵 DÜŞÜK | [ ] |

---

# 🔴 KRİTİK

## C1 — Master `SYSTEM_API_KEY` tarayıcıya iniyor ve tek paylaşılan sır

**Basit anlatım:**
Tüm müşterilerin (tenant) tüm verisini okuyup değiştirebilen, şirket açıp silebilen
"ana şifre" (master anahtar) var. Bu anahtar admin panelini açan kişinin tarayıcısına
kaydediliyor ve her istekte ağ üzerinden gönderiliyor. Yani admin panelinde tek bir
zafiyet, adminin bilgisayarına bulaşan bir virüs ya da (şifresiz bağlantıda) ağ
dinlemesi = **bütün şirketlerin verisi tek seferde ele geçirilir**. Ayrıca herkes
aynı anahtarı kullanıyor; kimin ne yaptığı belli değil ve anahtar değiştirilemiyor.

**Teknik detay:**
- Ham `SYSTEM_API_KEY` admin panelinde `sessionStorage`'a yazılıyor ve `X-System-API-Key`
  header'ı olarak her admin isteğinde gönderiliyor.
- Bu header `admin_tables.py`'de **herhangi bir tenant'ın herhangi bir tablosunda**
  `SELECT/INSERT/UPDATE/DELETE`, `admin.py`/`tenants.py`'de tenant oluştur/sil yetkisi verir.
- Tek, statik, tüm sistemde paylaşılan sır; per-admin kimlik yok, rotasyon yok, iptal yok.

**Nerede:**
- `ERP-Frontend/src/features/admin/store/adminStore.ts:16` (`sessionStorage.setItem('adminSystemKey', …)`)
- `ERP-Frontend/src/features/admin/services/adminApi.ts:22` (`X-System-API-Key` gönderimi)
- `ERP-Frontend/src/app/admin/(panel)/companies/page.tsx:34`
- `ERP-Backend/backend/app/api/deps.py:234` (`verify_system_api_key`)
- `ERP-Backend/backend/app/api/v1/admin_tables.py` (tüm tablo düzenleme uçları)

**Kritiklik: 🔴 KRİTİK** — istismar edilirse tüm tenant'lar düşer; tek nokta (single point of failure).

**Nasıl çözerim:**
1. Ham `SYSTEM_API_KEY`'i **tarayıcıdan tamamen çıkar.** Master anahtar yalnızca
   sunucu-sunucu provisioning (yeni tenant açma otomasyonu) için kalsın.
2. Admin panelini **gerçek hesap tabanlı** kimlik doğrulamaya çevir: ayrı bir "platform
   admin" kullanıcı tablosu/rolü + kısa ömürlü JWT. `admin/login` zaten JWT üretiyor
   (`admin.py:50`); güçlü uçlar (`admin_tables`, tenant CRUD) ham anahtar yerine bu
   **kısa ömürlü admin JWT'sini** doğrulamalı (rol claim'i + kısa exp + zorunlu MFA).
3. Admin işlemlerini **denetim loguna** yaz (kim, hangi tenant, hangi kayıt, ne zaman).
4. Geçici hızlı önlem (tam çözüm gelene kadar): admin uçlarını IP allowlist / VPN /
   ayrı ağ arkasına al; master anahtarı hemen rotasyona uygun hale getir.

**Neyi araştırmalıyım:**
- "Broken Access Control" ve "privileged admin panel" — OWASP Top 10 A01:2021.
- "Backend for Frontend (BFF) auth pattern" — sırrı istemciye vermeden admin API çağırma.
- FastAPI'de rol tabanlı JWT: `Depends` ile scope/rol doğrulama; "FastAPI security scopes".
- Admin panelinde **MFA/TOTP** (`pyotp`) ekleme.
- "Audit logging for admin actions" — hangi alanlar loglanmalı (aktör, aksiyon, hedef, önce/sonra).

---

# 🟠 YÜKSEK

## H1 — Login'de kaba kuvvet (brute-force) koruması ve hesap kilitleme yok

**Basit anlatım:**
Saldırgan bir kullanıcının şifresini binlerce kez deneyerek bulmaya çalışabilir.
Sistem yanlış denemeleri saymıyor, belli sayıdan sonra hesabı kilitlemiyor ve
"dakikada en fazla X deneme" sınırı uygulamıyor. Ayarlarda böyle bir sınır tanımı
**var ama hiçbir yerde kullanılmıyor** — yani yanlış bir güven veriyor.

**Teknik detay:**
- `auth_service.login()` başarısız denemeyi saymıyor, lockout yok.
- `RATE_LIMIT_PER_MINUTE` ayarı tanımlı fakat kodda hiç referans edilmiyor (ölü config).
- Tek savunma nginx'teki global `30r/s` limiti — login için çok yüksek (saniyede ~30 deneme).

**Nerede:**
- `ERP-Backend/backend/app/services/auth_service.py:48`
- `ERP-Backend/backend/app/core/config.py:38` (`RATE_LIMIT_PER_MINUTE` — kullanılmıyor)
- `ERP-Backend/nginx/default.conf` (`limit_req … rate=30r/s`)

**Kritiklik: 🟠 YÜKSEK** — zayıf şifreli hesaplar ele geçirilebilir.

**Nasıl çözerim:**
1. Uygulama katmanında **rate limit** ekle. Redis zaten var → login/refresh/forgot-password/
   reset uçlarına IP + e-posta bazlı sayaç koy (ör. `slowapi` veya elle Redis `INCR + EXPIRE`).
2. **Hesap kilitleme / gecikme:** N başarısız denemeden sonra artan gecikme (exponential
   backoff) veya geçici kilit; başarılı girişte sıfırla. Kullanıcı numaralandırmasına
   (enumeration) yol açmayan mesajlar kullan.
3. nginx login rate'ini ayrı ve düşük bir zone'a çek (ör. `/api/v1/auth/login` için `5r/m`).

**Neyi araştırmalıyım:**
- "slowapi FastAPI rate limiting" (Redis backend ile).
- "Account lockout vs. rate limiting" dengesi; OWASP "Blocking Brute Force Attacks" cheat sheet.
- nginx `limit_req_zone` — endpoint bazlı ayrı zone tanımı.
- "Credential stuffing" savunması; şüpheli girişte CAPTCHA tetikleme.

---

## H2 — 6 haneli şifre sıfırlama / e-posta doğrulama kodları kaba kuvvete açık

**Basit anlatım:**
Şifre sıfırlama ve e-posta doğrulama için gönderilen kod sadece 6 rakam (000000–999999).
Sistem yanlış kod denemelerini saymıyor ve belli denemeden sonra kodu iptal etmiyor.
Saldırgan bir e-posta adresini bilirse, 15 dakikalık süre içinde kodları hızlıca deneyerek
**şifreyi sıfırlayıp hesabı ele geçirebilir.**

**Teknik detay:**
- Kod üretimi `secrets.randbelow(900000)+100000` → yalnız 900.000 olasılık.
- `validate_password_reset_token()` / `verify_email()` yanlış denemeyi saymıyor, N denemeden
  sonra token'ı geçersiz kılmıyor. Rate limit da olmadığından deneme bütçesi çok yüksek.

**Nerede:**
- `ERP-Backend/backend/app/services/security_service.py:25` (`_generate_token`)
- `ERP-Backend/backend/app/services/security_service.py:158` (`validate_password_reset_token`)
- `ERP-Backend/backend/app/api/v1/auth.py:108` (`/validate-reset-token` — throttle yok)

**Kritiklik: 🟠 YÜKSEK** — hedefli hesap ele geçirme.

**Nasıl çözerim:**
1. **Deneme sayacı + iptal:** her kod için `attempts` tut; 5 yanlış denemede kodu geçersiz kıl.
2. Kod uzayını büyüt: 6 haneli yerine 8+ karakter alfanümerik veya `secrets.token_urlsafe`.
3. reset/validate/verify uçlarına e-posta + IP bazlı rate limit (H1 ile aynı altyapı).
4. Süreyi kısalt (halihazırda 15 dk) ve tek kullanımlık yap (kullanınca hemen sil — mevcut).

**Neyi araştırmalıyım:**
- "OTP brute force protection", "one-time token entropy".
- OWASP "Forgot Password Cheat Sheet".
- `secrets.token_urlsafe` vs. numeric OTP tradeoff (SMS gerekmiyorsa uzun token daha güvenli).

---

## H3 — Backend, PostgreSQL ve Redis doğrudan sunucu portlarına açık

**Basit anlatım:**
Güvenlik önlemlerinin (başlıklar, hız limiti) uygulandığı kapı nginx. Ama backend (8000),
veritabanı (5432) ve önbellek (6379) da doğrudan sunucunun dış portlarına açılmış. Yani
saldırgan nginx'i **atlayıp** doğrudan bu servislere ulaşabilir; sunucu internete bakıyorsa
veritabanı bile dışarıdan denenebilir.

**Teknik detay:**
`docker-compose.yml`'de `db`, `redis`, `backend` servisleri host portlarına `ports:` ile
publish edilmiş. Servisler zaten iç `erp` bridge network'ünden birbirine erişiyor; dış
publish gereksiz ve nginx katmanını (güvenlik başlıkları + rate limit) devre dışı bırakıyor.

**Nerede:**
- `docker-compose.yml` — `db: 5432`, `redis: 6379`, `backend: 8000:8000`.

**Kritiklik: 🟠 YÜKSEK** — saldırı yüzeyini ciddi genişletir.

**Nasıl çözerim:**
1. Prod compose'da `db`, `redis`, `backend` için `ports:` publish'lerini **kaldır**
   (yalnız `expose:` yeterli — iç network erişimi devam eder).
2. Dışarı yalnız `nginx` (443/80) açık kalsın.
3. Ayrı bir `docker-compose.prod.yml` override dosyası tut; dev portlarını prod'a taşıma.
4. Sunucuda ayrıca host firewall (ufw/security group) ile yalnız 443'ü aç.

**Neyi araştırmalıyım:**
- Docker Compose `ports` vs `expose` farkı.
- "Docker publish port bypasses host firewall" (Docker iptables davranışı — önemli tuzak!).
- Ayrı prod override: `docker compose -f docker-compose.yml -f docker-compose.prod.yml`.

---

## H4 — Tenant içinde rol/yetki ayrımı yok (yetki modeli uygulanmamış)

**Basit anlatım:**
Bir şirkete davet edilen **her kullanıcı, o şirketin her şeyini yapabiliyor** gibi görünüyor:
satışçı kasadan para işleyebilir, kayıt silebilir, muhasebeye girebilir. "Kim neyi
görebilir/yapabilir" ayrımı (roller) kodda tasarlanmış (`row_acl` alanı var) ama hiçbir
yerde uygulanmıyor — herkes tam yetkili. İş açısından "görevler ayrılığı" (bir kişinin hem
fatura kesip hem ödeme onaylayamaması gibi) yok.

**Teknik detay:**
- `authorization.py` docstring'i açıkça: "tenant ekran kısıtı / rol menü süzme kullanılmıyor".
- Domain uçlarının tamamı yalnız `get_current_user`'a bağlı; rol/izin kontrolü yok.
  Yalnızca `is_superuser` / `is_primary_admin` var (kaba iki seviye), o da sadece
  `users.py` ve `tenants.py`'de kullanılıyor.
- `User.row_acl` alanı tanımlı ama her zaman `[]` ile yaratılıyor ve hiç denetlenmiyor.

**Nerede:**
- `ERP-Backend/backend/app/api/v1/authorization.py:56` (docstring)
- `ERP-Backend/backend/app/models/user.py:30` (`row_acl` — kullanılmıyor)
- `ERP-Backend/backend/app/api/v1/users.py:96` (`row_acl=[]`)
- Tüm domain uçları (sales/finance/stock/procurement/production) — yalnız `get_current_user`.

**Kritiklik: 🟠 YÜKSEK** — yetki yükseltme, iç kötüye kullanım, görevler ayrılığı ihlali,
KVKK açısından "yetkisiz erişim" riski.

**Nasıl çözerim:**
1. **RBAC tasarla:** rol tanımları (ör. Satış, Satınalma, Muhasebe, Depo, Yönetici) ve
   her role izin (permission) kümesi. Kullanıcı ↔ rol eşlemesi.
2. Backend'de merkezi bir `require_permission("finance.cash.write")` bağımlılığı yaz ve
   her hassas uca uygula. Frontend menü süzmesi **tek başına yeterli değil** — asıl kontrol
   sunucuda olmalı.
3. Kritik işlemlerde (ödeme onayı, iptal, silme) görevler ayrılığı / onay akışı düşün.
4. En azından ilk sürüm için "kaba rol" (yönetici / normal kullanıcı / salt-okunur) ile başla,
   zamanla ayrıntılandır.

**Neyi araştırmalıyım:**
- OWASP A01 "Broken Access Control" + "Function Level Authorization".
- RBAC vs ABAC; "least privilege" ilkesi.
- FastAPI "security scopes" / merkezi permission dependency deseni.
- IDOR testi: bir kullanıcının başka kayda erişip erişemediğini uçtan uca dene
  (özellikle `/{id}` alan uçlar — tenant izolasyonu var ama tenant içi sahiplik kontrolü?).

---

# 🟡 ORTA

## M1 — Kimlik doğrulamasız public kayıt her seferinde yeni DB şeması yaratıyor

**Basit anlatım:**
Herkes, hiçbir doğrulama olmadan kayıt formundan şirket açabiliyor ve her kayıt
veritabanında koca bir yeni bölüm (şema + tüm tablolar) yaratıyor. Bir saldırgan bunu
otomatikleştirip binlerce sahte şirket açarak veritabanını şişirebilir / servisi yavaşlatabilir.

**Teknik detay:**
- `POST /api/v1/registrations` public; CAPTCHA/throttle yok, provisioning'den önce e-posta
  doğrulaması yok. Her signup yeni Postgres şeması + tam tablo seti oluşturuyor (ağır işlem).

**Nerede:** `ERP-Backend/backend/app/api/v1/registrations.py:20`, `registration_service.py`,
`tenant_service.py:250` (`CREATE SCHEMA`).

**Nasıl çözerim:**
- Kayda **rate limit + CAPTCHA** ekle.
- Şema/tenant provisioning'i **e-posta doğrulaması sonrasına** ertele (önce "beklemede" kayıt,
  doğrulanınca şema aç).
- IP başına ve toplam günlük yeni-tenant limiti koy; anormal artışta alarm.

**Neyi araştırmalıyım:** "signup abuse prevention", "email verification before provisioning",
"tenant provisioning throttling", Cloudflare Turnstile / hCaptcha entegrasyonu.

---

## M2 — Token'lar `localStorage`'da + sunucu tarafı oturum iptali yok

**Basit anlatım:**
Giriş jetonları (token) tarayıcıda `localStorage`'da tutuluyor; sayfada bir XSS olursa
çalınabilir. Ayrıca "çıkış yap" dediğinde sunucu tarafında jeton iptal edilmiyor —
çalınan bir jeton süresi dolana kadar (yenileme jetonu 7 gün) geçerli kalıyor.

**Teknik detay:**
- `authStore.ts:46` token + refresh token `localStorage`'a yazılıyor.
- `auth.py:136` logout stateless; blacklist/revocation yok. Refresh TTL 7 gün.

**Nerede:** `ERP-Frontend/src/features/auth/store/authStore.ts:46`, `ERP-Backend/.../auth.py:136`.

**Nasıl çözerim:**
- İdeali: refresh token'ı **HttpOnly + Secure + SameSite cookie**'de tut (JS erişemez);
  access token bellekte. Bu, CSRF korumasıyla birlikte tasarlanmalı.
- Sunucu tarafı iptal: refresh token'lar için `jti` + Redis denylist (logout/şifre değişiminde iptal).
- Refresh TTL'i düşür veya "rotation" (her kullanımda yeni refresh + eskisini iptal) uygula.
- XSS'i baştan engelle (CSP sıkılaştırma — bkz. M6).

**Neyi araştırmalıyım:** "JWT storage localStorage vs httpOnly cookie", "refresh token rotation",
"token revocation with Redis denylist", "OWASP JWT Cheat Sheet".

---

## M3 — API dokümantasyonu (`/docs`, `/redoc`, `/openapi.json`) prod'da açık

**Basit anlatım:**
Tüm API'nin iç yapısını, uçlarını ve şemalarını gösteren dokümantasyon sayfaları canlıda
herkese açık. Saldırgana sistemin haritasını verir.

**Teknik detay:** `main.py:35` `docs_url="/docs"` sabit; nginx bunları proxy'liyor.

**Nerede:** `ERP-Backend/backend/app/main.py:35`, `ERP-Backend/nginx/default.conf`.

**Nasıl çözerim:** Prod'da ortam değişkenine göre kapat (`docs_url=None if not DEBUG else "/docs"`)
veya nginx'te `/docs`,`/redoc`,`/openapi.json` location'larını kaldır / auth arkasına al.

**Neyi araştırmalıyım:** "FastAPI disable docs in production", "conditional openapi url".

---

## M4 — Şifreleme anahtarı JWT sırrından türetiliyor

**Basit anlatım:**
e-Belge entegratör şifreleri gibi hassas veriler şifreleniyor ama şifreleme anahtarı,
giriş jetonlarını imzalayan anahtardan (JWT_SECRET_KEY) türetiliyor. İki farklı iş tek
anahtara bağlı: jeton sırrını değiştirirsen şifreli veriler çözülemez hale gelir; sır
sızarsa hem sahte jeton üretilebilir hem de şifreli veriler açılabilir.

**Teknik detay:** `encryption.py:22` — Fernet anahtarı `sha256(JWT_SECRET_KEY)`.

**Nerede:** `ERP-Backend/backend/app/core/encryption.py:22`.

**Nasıl çözerim:** Ayrı bir `DATA_ENCRYPTION_KEY` ortam değişkeni ekle; rotasyon planı
(anahtar sürümleme) düşün. Böylece JWT sırrı bağımsız döndürülebilir.

**Neyi araştırmalıyım:** "key separation principle", "Fernet key rotation / MultiFernet",
"envelope encryption", ileride KMS/Vault.

---

## M5 — Sır yönetimi: gerçek sırlar `.env`'de, döndürme ve merkezi yönetim yok

**Basit anlatım:**
Şifreler ve anahtarlar düz metin bir `.env` dosyasında duruyor (SMTP uygulama şifresi dahil).
Dosya git'e girmemiş (iyi) ama sırların düzenli değiştirilmesi (rotasyon), kimlerin
görebileceği ve sızarsa ne yapılacağı için bir plan yok. Şu an dosyadaki gerçek sırların
prod'a taşınmadan **hepsi değiştirilmeli.**

**Teknik detay:** `ERP-Backend/.env` içinde `POSTGRES_PASSWORD`, `REDIS_PASSWORD`,
`JWT_SECRET_KEY`, `SYSTEM_API_KEY`, `SMTP_PASSWORD` düz metin. `.env` `.gitignore`'da (doğrulandı).

**Nasıl çözerim:**
- Prod için **tüm sırları yeniden üret** (dev sırları asla prod'da kullanılmaz).
- `JWT_SECRET_KEY` ve `SYSTEM_API_KEY` kriptografik olarak güçlü (≥32 rastgele bayt) olmalı —
  doğrula.
- Sırları Docker/host secret store, cloud secret manager veya en azından erişimi kısıtlı
  `.env` (chmod 600, ayrı deploy kanalı) ile yönet.
- SMTP uygulama şifresi gibi sızma ihtimali olanları rotasyona uygun tut.

**Neyi araştırmalıyım:** "Docker secrets", "AWS/GCP Secret Manager", "HashiCorp Vault",
"secret rotation policy", `gitleaks`/`trufflehog` ile repo geçmişinde sır taraması.

---

## M6 — TLS/HSTS doğrulanmalı + CSP `unsafe-inline` içeriyor

**Basit anlatım:**
nginx yalnız şifresiz (HTTP/80) dinliyor; HTTPS'in nerede bittiği (yük dengeleyici mi?)
netleştirilmeli — trafik uçtan uca şifreli olmalı. Ayrıca sayfa güvenlik politikası (CSP)
"satır içi script"e izin veriyor; bu, XSS savunmasını zayıflatıyor.

**Teknik detay:**
- `nginx/default.conf` `listen 80;` — TLS terminasyonu upstream'de varsayılıyor. HSTS başlığı yok.
- CSP `script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net` — `unsafe-inline` XSS'i kolaylaştırır.

**Nasıl çözerim:**
- TLS'i doğrula: internetten backend'e kadar tüm hat HTTPS. HTTP → HTTPS 301 yönlendir.
- `Strict-Transport-Security` (HSTS) başlığı ekle.
- CSP'den `unsafe-inline`'ı kaldırmayı hedefle (nonce/hash tabanlı); en azından raporlama moduyla başla.
- `cdn.jsdelivr.net` bağımlılığını gözden geçir (self-host mümkün mü?).

**Neyi araştırmalıyım:** "nginx TLS termination + HSTS", "Content-Security-Policy nonce Next.js",
Mozilla Observatory / securityheaders.com ile skorlama.

---

# 🔵 DÜŞÜK

## L1 — Sabit-zamanlı olmayan sır karşılaştırması
**Anlatım:** Anahtar/kod karşılaştırmaları `==`/`!=` ile yapılıyor; teorik olarak zamanlama
saldırısına açık. **Teknik:** `deps.py:238` (`x_system_api_key != SYSTEM_API_KEY`),
`security_service.py:162` (token). **Çözüm:** `hmac.compare_digest` kullan.
**Araştır:** "timing attack constant time comparison".

## L2 — Yazdırma (print) çıktısında HTML enjeksiyonu
**Anlatım:** Teklif/kasa yazdırma ekranları veri alanlarını kaçırmadan (escape) HTML'e
gömüp yeni pencerede açıyor; içinde HTML olan bir alan script çalıştırabilir (çoğunlukla
self-XSS). **Teknik:** `quotePrint.ts:315` (`document.write`), `KasaDefteriGunSonuCikti.tsx:125`
(`firmaDetayHtml` raw). **Çözüm:** değerleri escape et; `document.write` yerine güvenli DOM
oluştur; kullanıcı verisini `dangerouslySetInnerHTML`'e verme. **Araştır:** "XSS via
window.open document.write", "HTML escaping".

## L3 — e-Belge `base_url` üzerinden yetkili SSRF
**Anlatım:** e-Belge entegratör adresi (base_url) yönetici tarafından serbestçe girilebiliyor;
kötü niyetli bir yönetici bunu iç ağ adresine çevirip sunucuyu iç servislere istek atmaya
zorlayabilir. Yetki gerektirdiği için düşük. **Teknik:** `ebelge_nes_service.py:52` `base_url`
config'ten geliyor. **Çözüm:** base_url'i bilinen sağlayıcı listesiyle (allowlist) sınırla;
iç IP/loopback'e çıkışı engelle. **Araştır:** "SSRF prevention allowlist", "block internal IP ranges".

## L4 — Güvenlik olay logu / denetim izi yok
**Anlatım:** Başarısız girişler, şifre sıfırlama, admin işlemleri gibi olaylar loglanmıyor;
saldırı fark edilemez, olay sonrası inceleme (forensics) yapılamaz. **Çözüm:** yapılandırılmış
(structured) güvenlik logu; başarısız login, yetki reddi, admin CRUD, şifre/e-posta değişimi
olaylarını yaz; merkezi log toplama + alarm. **Araştır:** "security logging & monitoring OWASP A09",
"structured logging FastAPI", KVKK erişim kayıtları.

## L5 — Bağımlılıklar sabitlenmemiş (lock/hash yok)
**Anlatım:** `requirements.txt` alt sınırlarla (`>=`) yazılmış; her derlemede farklı sürüm
gelebilir, güvenlik açığı olan sürüm sessizce girebilir. **Çözüm:** sürümleri sabitle (pin) +
lock/hash (`pip-compile`/`uv`); CI'da güvenlik açığı taraması. **Araştır:** `pip-audit`,
`safety`, `uv pip compile`, Dependabot/Renovate.

## L6 — Ölü kod: `TenantMiddleware` kayıtlı değil
**Anlatım:** Tanımlı bir middleware var ama uygulamaya eklenmemiş (izolasyon `deps.py`'de
yapılıyor, güvenlik açığı değil ama kafa karıştırıcı). **Çözüm:** ya kaldır ya da bilinçli
kullan. **Nerede:** `app/middlewares/tenant_middleware.py`.

---

# ✅ Zaten İyi Yapılmış Olanlar (koruyun / bozmayın)

- **SQL enjeksiyonu:** Sorgular parametreli; şema adları `SCHEMA_NAME_PATTERN` regex ile
  doğrulanıyor (dinamik `search_path`/DDL güvenli).
- **Dosya yükleme:** İçerik tipi + magic-byte doğrulaması (Pillow), boyut limiti, sabit dosya
  adı (path traversal yok), WEBP'e yeniden kodlama (zararlı yük temizlenir).
- **Şifre saklama:** bcrypt (rounds=12) + güç politikası.
- **Tenant izolasyonu:** JWT'deki tenant ile header tenant eşleşmesi zorunlu; şema başına ayrım.
- **Kimlik doğrulama kapsamı:** Tüm domain uçları `get_current_user` ile korunuyor (yetkisiz
  açık uç bulunmadı; yalnız auth/health/registrations bilinçli public).
- **Kullanıcı numaralandırma:** `forgot-password` her durumda aynı jenerik mesajı dönüyor.
- **Prod imajı:** Docker production stage non-root (`erp`) kullanıcıyla, `--reload` olmadan çalışıyor.
- **`.env` git'e girmemiş** (`.gitignore`'da).

---

# Genel Sertleştirme ve Nasıl Araştırırım (Kaynaklar)

### Uygulanacak genel adımlar
- [ ] Prod'da `DEBUG=false` doğrula (stack trace / hata detayı sızmasın).
- [ ] Güvenlik başlıklarını doğrula (CSP, HSTS, X-Frame-Options, nosniff) — `securityheaders.com`.
- [ ] Yedekleme + geri yükleme provası (PostgreSQL) ve şifreli yedek.
- [ ] Log'larda hassas veri (şifre, token, kart) sızmadığını doğrula.
- [ ] KVKK: kişisel veri işleme envanteri, saklama süreleri, erişim kayıtları, aydınlatma metni.

### Otomatik tarama araçları (kendi sisteminde çalıştır)
| Amaç | Araç |
|------|------|
| Python kod güvenlik statik analizi | `bandit` |
| Bağımlılık açığı taraması | `pip-audit`, `safety` |
| Sır (secret) taraması | `gitleaks`, `trufflehog` |
| Genel kural tabanlı SAST | `semgrep` (OWASP kural setleri) |
| Konteyner imaj açık taraması | `trivy`, `grype` |
| Dinamik uygulama tarama (DAST) | `OWASP ZAP` |
| Frontend bağımlılık | `npm audit` |
| Güvenlik başlığı skoru | Mozilla Observatory, securityheaders.com |

### Okunacak referanslar
- **OWASP Top 10 (2021)** — özellikle A01 Broken Access Control, A02 Cryptographic Failures,
  A05 Security Misconfiguration, A07 Auth Failures, A09 Logging Failures.
- **OWASP ASVS** — uygulama güvenliği doğrulama standardı (madde madde checklist).
- **OWASP Cheat Sheet Series** — Authentication, Password Reset, JWT, Multitenant, SSRF, XSS.
- **FastAPI Security** dokümantasyonu (OAuth2 scopes, dependencies).

---

# Önerilen Yol Haritası (sıra)

1. **C1** (master anahtar) — mimari, en yüksek etki.
2. **H3** (port exposure) + **M3** (docs kapat) — hızlı, düşük riskli kazanımlar.
3. **H1 + H2** (rate limit + lockout + OTP sertleştirme) — Redis ile ortak altyapı.
4. **H4** (RBAC) — daha büyük iş; en azından kaba rol ile başla.
5. **M1** (signup abuse), **M2** (token saklama/iptal), **M5** (sır rotasyonu).
6. **M4, M6** ve tüm **DÜŞÜK** + Genel Sertleştirme.
7. Kapanıştan sonra: bağımsız **sızma testi (pentest)** yaptır.

> Sonraki adım: Hangi maddeden başlayacağımıza karar verelim; ben o madde için
> somut kod değişikliği planı + uygulama çıkarayım.
