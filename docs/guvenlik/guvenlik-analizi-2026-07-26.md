# Run ERP — Uçtan Uca Güvenlik Analizi (2026-07-26)

> Bir saldırgan gözüyle yapılmış güncel statik + yapılandırma incelemesi. Amaç: dışarıdan
> saldırı yüzeyi, veri sızıntısı/çalınma riski ve açık noktaları çıkarmak.
>
> Kapsam: backend (FastAPI) + frontend (Next.js) + docker/nginx. Denetlenen dal: `main`.
> Bu **canlı sızma testinin (pentest) yerine geçmez.** Bir önceki tur: `guvenlik-denetimi.md`
> (2026-07-16). Bu doküman o denetimden bu yana neyin **kapandığını**, neyin **hâlâ açık**
> olduğunu ve o denetimde **olmayan yeni bulguları** doğrular.

---

## Özet tablo

| # | Bulgu | Seviye | Durum |
|---|-------|--------|-------|
| R1 | `test_r2.py` repo'da gerçek R2 yedek anahtarları (tüm tenant yedeklerine erişim) | 🔴 KRİTİK | ⏳ Kullanıcı aksiyonu (rotate + geçmiş temizliği) |
| Y1 | nginx bypass: frontend :3000 doğrudan açık + `X-Real-IP` sahtelenebilir | 🟠 YÜKSEK | ✅ Bu turda kod'da kapatıldı |
| Y2 | Kiracı içi rol/yetki (RBAC) yok — her kullanıcı her şeyi yapabilir | 🟠 YÜKSEK | ⏸️ Ertelendi (rol çalışması planlı) |
| Y3 | Prod config bayrakları güvensiz varsayılanda (`ADMIN_ACCEPT_RAW_KEY`, `COOKIE_SECURE`, `DEBUG`, CORS) | 🟠 YÜKSEK | ⏳ Canlı öncesi `.env` (checklist E/G) |
| O1 | Access token `localStorage`'da (XSS ile çalınabilir) | 🟡 ORTA | ✅ Bu turda bellek'e taşındı |
| O2 | e-Belge `base_url` üzerinden yetkili SSRF | 🟡 ORTA | ⏳ Canlıda geliştirilecek (kod'da not) |
| O3 | Admin audit IP'si `X-Forwarded-For` ile sahtelenebilir | 🟡 ORTA | ✅ Bu turda `X-Real-IP`'ye çevrildi |
| O4 | TLS/HSTS operasyonel doğrulama + sır rotasyonu | 🟡 ORTA | ⏳ Canlı öncesi (checklist G) |
| N-1 | Admin `search_lookup` gizli `users`/`tenants` tablolarını serbest metinle sayabiliyordu (PII) | 🔵 DÜŞÜK | ✅ Bu turda kod'da kapatıldı |
| D1 | Signup'ta CAPTCHA yok (yalnız IP throttle) | 🔵 DÜŞÜK | Açık |
| D2 | Bağımlılık pinleme/tarama (pip-audit/npm audit/trivy) CI'da yok | 🔵 DÜŞÜK | Açık |
| D3 | Yazdırma (print) çıktısında HTML enjeksiyonu (self-XSS) | 🔵 DÜŞÜK | Doğrulanmalı |

---

## ✅ Bir önceki denetimden bu yana kapatılmış olanlar (doğrulandı)

Saldırganın ilk bakacağı klasik yerlerin çoğu artık kapalı:

- **SQL enjeksiyonu:** Admin genel tablo aracı dahil (`admin_tables.py`) tablo/kolon adları
  model metadata **beyaz-listesinden** gelir, sorgular SQLAlchemy expression API ile
  parametreli. Şema adları `SCHEMA_NAME_PATTERN` ile doğrulanıyor. Enjeksiyon yüzeyi yok.
- **JWT sertleştirme:** algoritma sabit (`HS256`, `none` karışımı yok), `exp` zorunlu, `jti`
  ile sunucu-tarafı iptal, `token_version` (toplu oturum kapatma), `iss`/`aud`, kısa access
  ömrü (15 dk), refresh rotation + reuse detection. (`core/security.py`, `auth_service.py`)
- **Login brute-force:** IP bazlı rate limit + email bazlı kademeli kilit (1dk→5dk→kalıcı),
  Redis ile. nginx'te ayrı `login_limit 5r/s` zone. (`login_rate_limiter.py`, `auth.py`)
- **Admin master anahtar (eski C1):** parola + **TOTP MFA** + kısa ömürlü admin JWT + RBAC
  (super/support/read-only) + hassas işlemde **step-up** + **audit** log. (`admin_auth.py`,
  `deps.py`) — ham `SYSTEM_API_KEY` yalnız geçiş/break-glass (bkz. Y3).
- **Şifreleme anahtarı ayrımı (M4):** `DATA_ENCRYPTION_KEY` + MultiFernet ile JWT'den ayrık.
- **DB/Redis/backend host'a publish edilmiyor (H3):** yalnız `expose`, dışarı sadece nginx.
- **`/docs`,`/redoc`,`/openapi.json`** prod'da kapalı (`DEBUG=false`).
- **Signup abuse (M1):** ağır şema-üretiminden önce IP throttle.
- **Refresh token** web'de HttpOnly + (prod) Secure cookie'de; `localStorage`'da değil.
- **Şifre:** bcrypt (rounds=12) + güç politikası. **Dosya yükleme:** magic-byte doğrulama +
  WEBP'e yeniden kodlama + boyut limiti + sabit ad (path traversal yok).
- **Tenant izolasyonu:** JWT `tenant_id` = header `X-Tenant-ID` zorunlu eşleşme; şema başına ayrım.

---

## 🔴 R1 — KRİTİK: Repo'da gerçek R2 yedek anahtarları

**Sorun:** `test_r2.py` (kök dizin, `main`/`origin/main`'de commit `c704fe0`) düz metin
Cloudflare R2 `access_key` + `secret_key` içeriyor. Bucket = `run-erp-backup`, yani
**veritabanı yedekleri**. Bu anahtarlar = uygulamanın hiçbir katmanına dokunmadan **tüm
kiracıların tüm verisinin kopyasını indirme ve silme** yetkisi. Remote:
`github.com/imambakircayci/Run-ERP.git` — repo public ise/olduysa anahtarlar dışarıda sayılır.

**Aksiyon (sırayla, kullanıcı yapar):**
1. Cloudflare'de bu R2 anahtar çiftini **hemen döndür (rotate)**.
2. `test_r2.py`, `test_login.js`, `test_nav.js` sil (`git rm`).
3. Anahtarı **git geçmişinden** temizle (`git filter-repo` / BFG) + force-push; klonları yenile.
4. GitHub repo'sunun **private** olduğunu doğrula; secret-scanning/ihbar.
5. R2 erişim loglarında yetkisiz indirme oldu mu incele.

> Not: `.gitignore`'a `test_r2.py` eklemek yeterli DEĞİL — anahtar geçmişte kaldıkça geçerli;
> önce rotate, sonra geçmiş temizliği. Bu adımlar destructive (history rewrite) olduğundan
> commit'lenmedi; onayınla yürütülür.

---

## 🟠 YÜKSEK

### Y1 — nginx bypass: frontend :3000 + sahtelenebilir `X-Real-IP` ✅ (kapatıldı)
`docker-compose` frontend'i host'a `3000` ile açıyordu; `next.config` `/api/*`'ı `backend:8000`'e
rewrite ediyor. `host:3000/api/...` → nginx'i (rate-limit + güvenlik başlıkları) atlıyor; ayrıca
app IP-throttle `X-Real-IP`'ye güveniyor, Next bunu ezmediğinden sahtelenebiliyordu.

**Uygulanan çözüm (bu tur):**
- `docker-compose.yml`: frontend publish `127.0.0.1:${FRONTEND_HOST_PORT}:3000` — dış ağa kapalı,
  nginx iç `erp` ağından erişmeye devam eder.
- `next.config.ts`: `/api` rewrite **yalnız dev'de** aktif; prod'da tüm `/api` nginx üzerinden gider.

### Y2 — Kiracı içi RBAC yok ⏸️ (ertelendi)
Domain uçları (pos/kasa, sales_invoices, voucher_entries, stock…) yalnız `get_current_user`'a
bağlı; rol/izin kontrolü yok → bir şirketteki **her** kullanıcı kasadan para işler, fatura keser,
kayıt siler. `User.row_acl` tanımlı ama kullanılmıyor. **Kullanıcı bu rol çalışmasını ayrı
planladı.** Öneri: merkezi `require_permission("...")` bağımlılığı + kaba roller (Yönetici/Satış/
Muhasebe/Depo/Salt-okunur) + kritik işlemlerde görevler ayrılığı.

### Y3 — Prod config bayrakları ⏳ (canlı öncesi `.env`)
- `ADMIN_ACCEPT_RAW_KEY=false` yap → ham master anahtar RBAC/step-up/audit'i baypas etmesin.
- `COOKIE_SECURE=true` (HTTPS); `DEBUG=false` (doğrula); `ALLOWED_ORIGINS` gerçek prod domenine daralt.
- Bkz. checklist E + F.4.

---

## 🟡 ORTA

### O1 — Access token `localStorage`'da ✅ (kapatıldı)
XSS access token'ı (15 dk) çalabiliyordu. **Çözüm (bu tur):** access token yalnız bellekte
(zustand); `authStore` yazmıyor, `api.ts` bellekten okuyor; reload'da HttpOnly refresh cookie ile
`(dashboard)/layout.tsx` bootstrap'ı sessizce tazeliyor. Orta vadede CSP `unsafe-inline`
kaldırılıp nonce'lu CSP'ye geçilmeli (kalan XSS sertleştirmesi).

### O2 — e-Belge `base_url` SSRF ⏳ (canlıda geliştirilecek)
`base_url` admin ayarından gelir, allowlist/iç-IP engeli yok → kötü niyetli admin iç servislere/
metadata'ya istek attırabilir. Kod'da `ebelge_nes_service.py` başına `GÜVENLİK / YAPILACAK (O2)`
notu bırakıldı: allowlist + iç-IP reddi + `follow_redirects=False` + yalnız https.

### O3 — Audit IP sahteciliği ✅ (kapatıldı)
`deps.py:_client_ip` artık nginx'in doğruladığı `X-Real-IP`'yi kullanıyor (`X-Forwarded-For` değil)
→ admin denetim izi IP'si sahtelenemez.

### O4 — TLS/HSTS + sır rotasyonu ⏳ (canlı öncesi)
Uçtan uca HTTPS, HTTP→HTTPS 301, HSTS doğrulaması; prod'a çıkarken tüm dev sırları yeniden üret.
Bkz. checklist G.

---

## 🔵 DÜŞÜK / sertleştirme

### N-1 — Admin lookup gizli tabloları sayabiliyordu (PII) ✅ (kapatıldı)
`admin_tables.search_lookup` `ref_table`'ı `_ALL_TABLES.get()` ile alıp **HIDDEN_TABLES kontrolü
YAPMADAN** serbest metin araması yapıyordu. `users` bir tenant tablosu olduğundan `table.read`
yetkili (salt-okunur admin dahil) biri `GET /tenants/{id}/lookup/users?q=` ile tenant kullanıcı
**e-posta/adlarını sayabiliyordu** — tablo bilinçli "gizli" olmasına rağmen. **Çözüm (bu tur):**
`search_lookup`'a `ref_table in HIDDEN_TABLES` reddi eklendi (FK etiket çözümü etkilenmez).

### Diğer
- **D1:** Signup yalnız IP throttle ile korunuyor; CAPTCHA + e-posta doğrulaması *öncesi*
  provisioning yok → otomasyonla sahte tenant üretimi tam engellenmez.
- **D2:** `pip-audit` / `npm audit` / `trivy` / `gitleaks` CI'a bağlanmalı. (Not: birim testlerde
  30 baytlık test JWT anahtarı `InsecureKeyLengthWarning` verir → **prod JWT_SECRET_KEY ≥32 bayt** olmalı.)
- **D3:** Teklif/kasa yazdırma çıktılarında kullanıcı verisi escape'i doğrulanmalı (self-XSS).

---

## 🧪 Test kapsamı (bu tur)
`tests/test_security_regression_2026_07_26.py` — **24 yeni test** (mevcut suite ile toplam bu
koşuda 54 yeşil):
- **O3:** `_client_ip` güvenilir `X-Real-IP` alır, sahte `X-Forwarded-For`'u yok sayar, kırpar.
- **RBAC:** read_only yazamaz/yönetemez; support_admin tenant/admin yönetemez; super_admin tam;
  bilinmeyen rol yetkisiz; step-up + audit izin sınıfları.
- **Admin token izolasyonu:** kullanıcı access token'ı admin uçta principal üretmez; geçerli admin
  token üretir; ham anahtar yalnız `ADMIN_ACCEPT_RAW_KEY=true` iken kabul (kill-switch), yanlış/eksik reddedilir.
- **N-1:** `users`/`tenants`/`registration_requests` HIDDEN; `users` kayıtlı ama gizli.
- **M4:** ayrı DATA anahtarıyla roundtrip; eski JWT-türevli ciphertext hâlâ çözülür; yeni yazımlar
  JWT anahtarıyla açılamaz (ayrışma); bozuk token → None.

---

## Yol haritası (öncelik)
1. **R1** — R2 anahtar rotasyonu + geçmiş temizliği (bugün).
2. **Y3** prod `.env` bayrakları + **O4** TLS (canlı öncesi checklist).
3. **Y2** kiracı-içi RBAC (planlı ayrı çalışma).
4. **O2** SSRF (canlıda), **D1–D3**.
5. Kapanıştan sonra bağımsız **pentest**.
