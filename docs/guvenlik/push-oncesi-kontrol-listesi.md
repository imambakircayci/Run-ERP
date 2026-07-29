# Push Öncesi Kontrol Listesi (Güvenlik Turu)

> Güvenlik commit'lerini `main`/`ofu`'ya push etmeden önce çalıştırılacak doğrulamalar +
> deploy ön koşulları. Push, CI (`.github/workflows/deploy.yml`) ile sunucuya OTOMATİK
> deploy tetikler; bu yüzden liste bitmeden push edilmez.
>
> Son çalıştırma: 2026-07-25 · Dal: `main` · Kapsam: 8 güvenlik commit'i (N1/N2/N6, M6, H3, M1, N2-test, M4, deploy-fix)

---

## Bu turda push edilen commitler
```
d76e962 fix(deploy): .backup.env'i opsiyonel yap (eksikse deploy çökmesin)
e645e9b feat(guvenlik/M4): şifreli sırları DATA_ENCRYPTION_KEY'e taşıma script'i
379ba65 fix(guvenlik/M4): şifreleme anahtarını JWT_SECRET_KEY'den ayır
faf35d8 test(guvenlik/N2): login kilit testlerini Redis progresif implementasyona uyarla
ef3bd1d fix(guvenlik/M1): public signup'a IP bazlı abuse throttle
372a77b fix(guvenlik/H3): db ve redis'i host'a publish etme (yalnız iç ağ)
6d95709 fix(guvenlik/M6): CSP'yi HTML sayfalarına uygula + sertleştir + koşullu HSTS
d0fc839 fix(guvenlik): gömülü DB parolası (N1) + çift login (N2) + açılış çöküşü (N6)
```

---

## A. Kod / repo kontrolleri

- [x] **Git durumu:** `git rev-list --count origin/main..HEAD` (önde) ve `HEAD..origin/main` (arkada=0).
  Temiz fast-forward olmalı. → *8 önde, 0 arkada.*
  ```bash
  git rev-list --count origin/main..HEAD && git rev-list --count HEAD..origin/main
  ```
- [x] **Sır sızıntısı yok** (eklenen satırlarda DB parola / DATA key / private key):
  ```bash
  git diff origin/main..HEAD | grep -E "^\+" | grep -iE "PRIVATE KEY|_KEY\s*=\s*['\"][A-Za-z0-9_-]{20}|password\s*=\s*['\"][A-Za-z0-9]{12}"
  ```
- [x] **`.env` / `.backup.env` commit edilmemiş** (gitignore'da):
  ```bash
  git ls-files | grep -E "/\.env$|\.backup\.env$"   # BOŞ olmalı
  ```
- [x] **Değişen güvenlik dosyaları working tree'de temiz** (test edilen = commit'lenen).
  `git status --short` içinde güvenlik dosyaları görünmemeli (başka feature WIP'i olabilir).

## B. Migration kontrolleri

- [x] **Tek temiz head** (otoriter, statik regex DEĞİL — merge/tuple down_revision'ları kaçırır):
  ```bash
  docker compose exec backend alembic heads     # tek head göstermeli
  docker compose exec backend alembic current   # DB head'de mi
  ```
  > Not: proje `alembic upgrade heads` (çoğul) kullanır; birden çok head olsa bile çakışmadıkça sorun değildir.
- [x] **Yeni migration idempotent** (create_all + migration çakışması / restart döngüsü yok — bkz. N6).
  Enum/tablo varken `docker compose restart backend` → HEALTHY kalmalı.

## C. Build / runtime / test

- [x] **Backend build + startup healthy** (committed kod):
  ```bash
  docker compose build --no-cache backend && docker compose up -d --force-recreate backend
  docker compose ps backend   # healthy
  ```
  > OneDrive yolunda `COPY . .` cache'e takılabilir → kod değişince **`--no-cache`** kullan.
- [x] **Tam test suite yeşil** (integration hariç):
  ```bash
  docker compose exec backend pip install -q -r requirements-dev.txt
  docker compose exec backend python -m pytest tests --ignore=tests/integration -q
  ```
  → *244 geçti.* (`tests/integration/test_sales_flows_e2e_api.py` container'da `parents[4]`
  collection hatası verir — önceden var, yol varsayımı, güvenlikten bağımsız.)
- [x] **nginx config geçerli:** `docker compose run --rm --no-deps nginx nginx -t`
- [x] **docker-compose geçerli** (`.backup.env` VAR ve YOK iken):
  ```bash
  docker compose config >/dev/null && echo OK
  mv .backup.env .backup.env.bak; docker compose config >/dev/null && echo "OK (dosya yokken)"; mv .backup.env.bak .backup.env
  ```

## D. Bu turdaki değişikliklere özel doğrulamalar

- [x] **H3:** host portları kapalı: `localhost:5432` ve `:6379` KAPALI, `:8080` açık.
- [x] **M6:** HTML sayfası CSP başlığı alıyor (`curl -sD - -o /dev/null http://localhost:8080/login | grep -i content-security`),
  tarayıcıda konsol CSP ihlali yok, e-Belge srcDoc iframe render oluyor, HSTS yalnız https'te.
- [x] **M1:** signup throttle — aynı IP'den 3'ten fazla kayıt → 429 (X-Real-IP ile).
- [x] **M4:** DATA_ENCRYPTION_KEY ile re-encrypt sonrası **DATA-only decrypt** (JWT'siz) çalışıyor = decoupling.
- [x] **N2:** login 3. hatalı denemede `ACCOUNT_LOCKED` (Redis progresif kilit).

---

## E. 🚀 Deploy ön koşulları (sunucu `.env` — güvenli varsayılanları var, deploy'u BOZMAZ)

Bunlar boş/varsayılan bırakılırsa deploy çalışır ama prod güvenliği eksik kalır:

| Ayar | Neden | Değer |
|------|-------|-------|
| `DATA_ENCRYPTION_KEY` | M4 — JWT'den ayrı şifreleme anahtarı | Sunucuda **taze** üret: `python -c "import secrets;print(secrets.token_urlsafe(48))"` |
| `COOKIE_SECURE` | Refresh cookie yalnız HTTPS'te + HSTS | `true` (prod HTTPS) |
| `ALLOWED_ORIGINS` | CORS | Gerçek prod domain (şu an localhost) |
| `.backup.env` | restic/R2 yedekleme sırları | Sunucuda olmalı (yoksa app açılır, yedek çalışmaz — d76e962) |

## F. Deploy SONRASI adımlar

1. **super_admin bootstrap** (yoksa): `docker compose exec backend python -m app.scripts.admin_cli create-superadmin --email ... ` (≥2 adet).
2. **M4 re-encrypt:** `docker compose exec backend python -m app.scripts.reencrypt_secrets --dry-run` → sonra `... reencrypt_secrets`.
3. **N1 — DB parolasını DEĞİŞTİR** (git geçmişinde `c704fe0`'da açıktaydı).
4. (İleri) **Aşama 5:** `ADMIN_ACCEPT_RAW_KEY=false` + `SYSTEM_API_KEY` rotasyonu; sonra JWT_SECRET_KEY rotasyonu (M4 sayesinde güvenli).

---

## G. 🔴 Bu tura eklenen — canlı öncesi ZORUNLU (2026-07-26 analizi)

> Kaynak: `docs/guvenlik/guvenlik-analizi-2026-07-26.md`

- **R1 (KRİTİK) — Sızmış R2 yedek anahtarları:** `test_r2.py` (kökte, `c704fe0`'da commit'li)
  gerçek Cloudflare R2 `access_key`+`secret_key` içerir → **tüm tenant yedeklerine** erişim/silme.
  - [x] 2) `test_r2.py`/`test_login.js`/`test_nav.js` **silindi** + `.gitignore` guard (`6d08d27`, ofu'ya push'lu).
  - [ ] 1) Cloudflare'de anahtarı **HEMEN döndür (rotate)** — TEK gerçek çözüm; silme yeterli değil.
  - [ ] 3) git **geçmişinden temizle** (`git filter-repo`/BFG) + force-push (anahtar `c704fe0`+ geçmişte duruyor).
  - [ ] 4) repo'nun **private** olduğunu doğrula; 5) R2 erişim loglarında yetkisiz indirme var mı bak.
- [ ] **O4 — TLS/HSTS operasyonel doğrulama:** internetten backend'e kadar uçtan uca HTTPS; HTTP→HTTPS 301;
  `COOKIE_SECURE=true`; `curl -sD- https://<domain>/login | grep -i strict-transport` HSTS dönüyor mu;
  securityheaders.com / Mozilla Observatory skoru. Prod'a çıkarken **tüm dev sırlarını** (JWT_SECRET_KEY,
  SYSTEM_API_KEY, DB/Redis/SMTP parolaları) yeniden üret.
- [ ] **O2 — e-Belge base_url SSRF (canlıda geliştirilecek):** `ebelge_nes_service.py` +
  `ebelge_document_service.py` içindeki `base_url` dış isteklerine allowlist + iç-IP (loopback/özel/
  link-local `169.254.169.254`) engeli + `follow_redirects=False` + yalnız https ekle. (Kod içinde
  `GÜVENLİK / YAPILACAK (O2)` notu bırakıldı.)

## H. ✅ Bu turda kod'da kapatılanlar (2026-07-26)

- [x] **Y1 — nginx bypass:** frontend host publish `127.0.0.1`'e bağlandı (`docker-compose.yml`) +
  Next `/api` rewrite yalnız dev'de (`next.config.ts`) → `:3000/api` ile nginx atlama kapandı.
- [x] **O1 — Access token localStorage'dan bellek'e:** `authStore` token'ı artık yazmıyor;
  `api.ts` bellekten okuyor; reload'da HttpOnly refresh cookie ile bootstrap (`(dashboard)/layout.tsx`).
  → XSS access token'ı çalamaz.
- [x] **O3 — Audit IP sahteciliği:** admin denetim izi IP'si artık `X-Real-IP` (nginx doğrular),
  `X-Forwarded-For` değil (`app/api/deps.py:_client_ip`).

---

## Sonuç
8 commit push'a hazır, bilinen bug yok, testler yeşil (244). Push → CI otomatik deploy.
Push etmeden önce E bölümündeki sunucu `.env` ön koşullarını ve F'deki deploy-sonrası
adımların hazır olduğunu teyit et.
