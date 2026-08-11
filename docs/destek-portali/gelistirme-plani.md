# Admin Destek Portalı — Geliştirme Planı

> Amaç: Platform adminlerinin (super_admin / support_admin) bir tenant'ın sistemine bağlanıp
> kullanıcının aldığı hatayı ve yaptığı işlemleri görebilmesi, gerekirse yerinde müdahale
> edebilmesi. Tüm erişim iz bırakır.
>
> Durum: PLAN · Tarih: 2026-07-28 · İlgili: [admin-auth-tasarim.md](../guvenlik/admin-auth-tasarim.md)

---

## 1. Verilen kararlar

| Karar | Seçim |
|-------|-------|
| Bağlanan admin'in yetkisi | **Tam yetki** — tenant kullanıcısının yapabildiği her şey |
| Tenant onayı | **Gerekmez** — bunun yerine tam şeffaflık (görünür bant + audit + tenant yöneticisine geçmiş) |
| Hata toplama | **İkisi birden** — kendi `error_log` tablomuz + Sentry |
| Tenant audit kapsamı | **Tüm yazma istekleri** — jenerik middleware |
| Yetkili roller | `super_admin` + `support_admin` (`read_only` bağlanamaz) |

### 1.1 Tam yetki kararının dengelenmesi

"Tam yetki" seçildi. Kaza ve kötüye kullanım riskini yetkiyi kısmadan şu üç mekanizmayla
dengeliyoruz:

1. **Zorunlu sebep (reason):** destek oturumu açarken serbest metin sebep girilmeden token
   üretilmez.
2. **Step-up:** oturum açılışında TOTP yeniden doğrulanır (`STEP_UP_PERMISSIONS`'a
   `support.impersonate` eklenir).
3. **Kimlik uçları hariç:** destek token'ı ile parola değiştirme, e-posta değiştirme,
   MFA sıfırlama, kullanıcı oluşturma/silme, refresh üretme **yapılamaz** (bkz. 6.4).
   Bu bir yetki kısıtı değil, hesap ele geçirme (account takeover) korumasıdır — destek
   personeli müşterinin hesabını kalıcı olarak devralamamalı.

---

## 2. Mevcut durum ve boşluklar

| Parça | Durum |
|---|---|
| `platform_admins` + parola/TOTP/kilit | ✅ var |
| RBAC (`core/auth/rbac.py`) + step-up | ✅ var |
| `admin_audit_log` (append-only, public) | ✅ var — ama **yalnız admin panel işlemleri** |
| Admin portal kabuğu `/admin` | ✅ var |
| Tenant kullanıcı aktivitesi audit'i | ❌ **yok** |
| Hata kaydı / request-id / stack trace saklama | ❌ **yok** |
| `audit.view` izninin endpoint + ekranı | ❌ **yok** (izin tanımlı, karşılığı yok) |
| Tenant'a bağlanma (impersonation) | ❌ **yok** |

---

## 3. Aşama 0 — Korelasyon temeli (request-id)

Her şeyin bağ noktası. Kullanıcı "hata aldım" dediğinde elimizdeki tek anahtar bu olacak.

**Backend**
- `app/middlewares/request_context.py` — yeni.
  - Her isteğe `request_id = uuid4().hex[:16]` atar, `request.state.request_id` + `ContextVar`.
  - Yanıta `X-Request-Id` başlığı ekler (CORS `expose_headers`'a eklenmeli).
- `app/main.py` — tüm exception handler'ların gövdesine `"request_id"` alanı eklenir.
- `app/schemas/common.py` — `APIResponse` opsiyonel `request_id` alanı.

**Frontend**
- `src/services/api.ts` — response interceptor hata dalında `X-Request-Id`'yi okur,
  hata nesnesine iliştirir.
- Hata bildirimlerinde (toast/alert) küçük punto "Destek kodu: `a1b2c3…`" gösterilir.

**Çıktı:** kullanıcı ekran görüntüsündeki kodu söyler → admin portalda tek aramayla
isteğin tamamına ulaşır.

---

## 4. Aşama 1 — Tenant aktivite audit'i

### 4.1 Veri modeli — `public.activity_log`

Merkezi tablo (tenant şemasında değil) — çapraz tenant sorgu ve destek konsolu için gerekli.

```
id                  bigserial PK
occurred_at         timestamptz NOT NULL DEFAULT now()   -- partition anahtarı
request_id          text        NOT NULL                 -- Aşama 0 ile bağ
tenant_id           uuid        NOT NULL
actor_user_id       uuid                                 -- tenant kullanıcısı
actor_email         text
actor_type          text        NOT NULL                 -- 'user' | 'support' | 'system'
impersonator_id     uuid                                 -- destek oturumunda admin id
impersonator_email  text
support_session_id  uuid                                 -- FK -> support_sessions
method              text        NOT NULL
path                text        NOT NULL
route_template      text                                 -- '/api/v1/sales-orders/{id}'
status_code         int         NOT NULL
duration_ms         int
ip                  text
user_agent          text
entity_type         text                                 -- route'tan çıkarım
entity_id           text
request_body        jsonb                                -- MASKELİ, boyut sınırlı
error_code          text                                 -- başarısızsa
error_message       text
```

- İndeks: `(tenant_id, occurred_at)`, `(request_id)`, `(actor_user_id, occurred_at)`,
  `(support_session_id)`, kısmi indeks `WHERE status_code >= 400`.
- Saklama varsayılanı **12 ay** (`ACTIVITY_AUDIT_RETENTION_DAYS`).
- Append-only: uygulama yalnız INSERT yapar.

> **Uygulama notu — partition'dan vazgeçildi.** Açılışta `Base.metadata.create_all`
> çalıştığı için (bkz. `main.py` lifespan) tablo modelden düz tablo olarak yaratılıyor;
> partition'lı tablo `create_all` ile üretilemez ve migration ile çakışırdı. Bu yüzden
> düz tablo + `occurred_at` indeksi + toplu (batch) DELETE ile saklama uygulanıyor.
> Hacim gerçekten sorun olursa partition'a geçiş ayrı bir migration işidir.

### 4.2 Middleware — `app/middlewares/activity_audit.py`

- **Kapsam:** `POST/PUT/PATCH/DELETE` (hepsi) + `GET` yalnızca `status >= 400` ise.
- **Hariç (hiç kaydedilmez):** `/api/v1/health`, `/api/v1/auth/refresh`,
  `/api/v1/admin/auth/refresh`, `/api/v1/client-errors`, `/docs`, `/redoc`, `/openapi.json`.
- **Kaydedilir ama gövdesi hiç saklanmaz:** `/api/v1/auth/login`, `/api/v1/admin/auth/*`,
  parola değiştirme/sıfırlama uçları. (Plan başlangıçta login'i tamamen hariç tutuyordu;
  "kullanıcı giriş yapamıyor" desteğin en sık vakası olduğu için kayıt tutulur, yalnız
  gövde atılır — maskeleme listesine güvenmek yerine kimlik bilgisi hiç yazılmaz.)
- **Maskeleme:** anahtar adı `password|passwd|token|secret|totp|otp|hashed|api_key|card|iban`
  içeriyorsa değer `"***"`. Özyinelemeli, listelerde de çalışır.
- **Boyut:** gövde `ACTIVITY_AUDIT_BODY_MAX_BYTES` (varsayılan 8 KB) üstündeyse
  `{"_truncated": true}`. JSON olmayan gövde (multipart/binary) kaydedilmez.
- **Yazma yolu:** ana istek transaction'ına bulaşmaması için ayrı session, `BackgroundTask`
  ile yanıttan sonra. Audit yazımı başarısız olursa **istek başarısız olmaz** (log'lanır).
- **Kapatma anahtarı:** `ACTIVITY_AUDIT_ENABLED` (varsayılan `true`).

### 4.3 Riskler
- Yazma amplifikasyonu: her POST +1 INSERT. Yoğun tenantlarda partition + retention şart.
- `request_body` KVKK kapsamına girebilir → maskeleme listesi ve saklama süresi bilinçli
  seçildi; `error_log` ile birlikte "kişisel veri işleme envanteri"ne eklenmeli.

---

## 5. Aşama 2 — Hata toplama

### 5.1 `public.error_log`

```
id             bigserial PK
occurred_at    timestamptz NOT NULL DEFAULT now()
request_id     text
tenant_id      uuid
user_id        uuid
source         text NOT NULL         -- 'backend' | 'frontend'
level          text NOT NULL         -- 'error' | 'warning'
http_status    int
error_code     text
exc_type       text                  -- 'ValueError', 'TypeError'…
message        text NOT NULL
stack_trace    text
path           text
method         text
request_body   jsonb                 -- MASKELİ
user_agent     text
fingerprint    text                  -- gruplama: hash(exc_type + normalize(path) + üst frame)
sentry_event_id text
occurrence_count int                 -- aynı fingerprint tekrarı (rollup)
```

- İndeks: `(tenant_id, occurred_at DESC)`, `(fingerprint, occurred_at DESC)`, `(request_id)`.
- Aylık partition + saklama **6 ay** (`ERROR_LOG_RETENTION_DAYS`).

### 5.2 Backend yakalama
- `app/main.py`'ye `@app.exception_handler(Exception)` — şu an **yok**, işlenmemiş her hata
  Starlette'in ham 500'üne düşüyor. Eklendiğinde: `error_log`'a yaz + Sentry'ye gönder +
  `{"success": false, "message": "Sunucu hatası.", "request_id": …}` döndür.
- Mevcut `DBAPIError` / `ERPException` handler'ları da 5xx durumunda `error_log`'a yazar.
  `ERPException` 4xx'ler yazılmaz (kullanıcı hatası → `activity_log`'da zaten var).

### 5.3 Ön yüz yakalama
- Yeni uç: `POST /api/v1/client-errors` — tenant auth'lu, IP+kullanıcı bazlı rate-limit
  (dakikada 20). Gövde: `{message, stack, path, request_id?, component?}`.
- `src/app/error.tsx` + `global-error.tsx` (Next.js App Router error boundary) ve
  `services/api.ts` içindeki beklenmeyen hata dalı bu ucu çağırır.
- Kaynak haritası (source map) olmadan stack anlamsız → `next.config.ts`'te
  `productionBrowserSourceMaps` veya Sentry webpack plugin ile upload.

### 5.4 Sentry
- Backend: `app/core/observability.py`. `SENTRY_DSN` boşsa **hiç kurulmaz** (varsayılan boş);
  `sentry-sdk` kurulu değilse uyarı log'lar ve devam eder — yani paket şu an
  `requirements.txt`'te YOK, DSN kararı verildiğinde eklenecek.
  `send_default_pii=False`, `traces_sample_rate=0`, tag olarak `tenant_id`, `request_id`,
  `route_template`. `before_send` çerezleri/gövdeyi atar, hassas başlıkları maskeler.
- **Frontend Sentry (`@sentry/nextjs`) henüz eklenmedi** — ağır bir bağımlılık ve build
  eklentisi getirdiğinden §10'daki "self-hosted mı, bulut mu" kararına bağlandı. Ön yüz
  hataları şimdiden kendi tablomuza akıyor (`POST /client-errors`).

> **Dikkat:** Sentry dış servistir; müşteri verisi (hata mesajı, path, tenant id) oraya çıkar.
> Kendi barındırdığınız Sentry yoksa bu bir veri aktarımıdır ve sözleşme/KVKK tarafında
> teyit ister. DSN boş bırakılarak sadece kendi tablomuzla da çalışır.

---

## 6. Aşama 3 — Destek oturumu (impersonation) — backend

### 6.1 `public.support_sessions`

```
id             uuid PK
admin_id       uuid NOT NULL          -- platform_admins.id
admin_email    text NOT NULL
tenant_id      uuid NOT NULL
target_user_id uuid NOT NULL          -- kimin adına bağlanıldı
target_email   text NOT NULL
reason         text NOT NULL          -- ZORUNLU
started_at     timestamptz NOT NULL DEFAULT now()
expires_at     timestamptz NOT NULL   -- started_at + 30 dk
ended_at       timestamptz
end_reason     text                   -- 'manual' | 'expired' | 'revoked'
ip             text
access_jti     text                   -- iptal için
write_count    int NOT NULL DEFAULT 0
```

### 6.2 Token — `app/core/auth/support_tokens.py`

Ayrı tip; normal kullanıcı token'ından **ayırt edilebilir** olması şart:

```json
{
  "sub": "<target_user_id>",
  "tenant_id": "<tenant_id>",
  "email": "<target_email>",
  "type": "support_access",
  "act": { "sub": "<admin_id>", "email": "<admin_email>" },
  "sid": "<support_session_id>",
  "jti": "...", "exp": "+30dk", "tv": <user.token_version>
}
```

- `act` (actor) claim'i RFC 8693 deseni — "asıl aktör admin".
- **Refresh yok.** Süre dolarsa yeni destek oturumu açılır (yeni sebep, yeni step-up).
- **İptal Redis'te değil, DB'de.** Her istekte `support_sessions` kaydı okunur;
  `ended_at` doluysa veya `expires_at` geçmişse 401. Redis denylist'e göre üstünlüğü:
  tek doğruluk kaynağı, Redis kesintisinde tutarsızlık yok, "oturumu bitir" anında etkili.
  Bedeli: istek başına bir indeksli PK okuması.
- **Break-glass ile açılamaz.** Ham `SYSTEM_API_KEY` ile gelen çağrıda aktör kimliği
  bilinmediğinden destek oturumu reddedilir (denetim izi "kim bağlandı"yı cevaplayamazdı).

### 6.3 Uçlar — `app/api/v1/support.py`

| Uç | İzin | Not |
|---|---|---|
| `POST /admin/support/sessions` | `support.impersonate` + step-up | body: `{tenant_id, target_user_id, reason}` → token döner, audit `support.session.start` |
| `DELETE /admin/support/sessions/{id}` | `support.impersonate` | jti denylist, audit `support.session.end` |
| `GET /admin/support/sessions` | `audit.view` | aktif + geçmiş |
| `GET /admin/support/tenants` | `audit.view` | tenant listesi + son 24s hata/aktivite sayacı |
| `GET /admin/support/users?tenant_id=` | `audit.view` | bağlanılacak kullanıcıyı seçmek için |
| `GET /admin/support/activity` | `audit.view` | filtre: tenant, kullanıcı, tarih, status, q |
| `GET /admin/support/errors` / `/{id}` | `audit.view` | gruplu liste + stack trace detayı |
| `GET /admin/support/timeline` | `audit.view` | `activity_log` + `error_log` birleşik akış |
| `GET /admin/audit` | `audit.view` | mevcut `admin_audit_log`'un eksik okuma ucu |

**RBAC eklemeleri** (`core/auth/rbac.py`):
- `PERM_SUPPORT_IMPERSONATE = "support.impersonate"` → `super_admin` + `support_admin`
- `STEP_UP_PERMISSIONS`'a eklenir
- `SELF_AUDITED_PERMISSIONS`'a eklenir (kendi detaylı audit'ini yazar)

### 6.4 `deps.get_current_user` genişletmesi

- `payload["type"]` artık `{"access", "support_access"}` kabul eder.
- `support_access` ise:
  - `support_sessions` kaydı okunur; `ended_at` dolu veya `expires_at` geçmişse → 401.
  - `request.state.support_session` doldurulur (middleware ve bant için).
  - `must_change_password` / `email_verified` kapıları **atlanır** (destek girişini engellememeli).
  - `user.is_active` ve `tv` kontrolleri **aynen kalır**.
- **Yasaklı yollar** (`SUPPORT_FORBIDDEN_PATHS`) — 403 `SUPPORT_ACTION_FORBIDDEN`:
  - `POST /users/me/change-password`, `/users/me/email-change/*`
  - `POST /users` (kullanıcı oluşturma), `DELETE /users/{id}`, kullanıcı rol/yetki değiştirme
  - `POST /auth/refresh`, `POST /auth/logout-all`
- `GET /users/me` yanıtına `support_session: {admin_email, expires_at, reason}` eklenir.

### 6.5 Şeffaflık
- Aktivite middleware'i destek oturumunda `actor_type='support'` + `impersonator_*` doldurur;
  **başarılı** bir yazma olduğunda `support_sessions.write_count`'u artırır.
- Tenant tarafı: `GET /api/v1/support-sessions` — şirket yöneticisi (superuser / ana
  yönetici) şirketin tüm destek oturumlarını, diğer kullanıcılar yalnız kendi adlarına
  açılanları görür.
- `GET /users/me` yanıtı aktif oturumda `support_session` alanını taşır (bant için).

---

## 7. Aşama 4 — Portal ön yüzü

| Rota | İçerik |
|---|---|
| `/admin/support` | Destek konsolu: tenant seçici, son hatalar (gruplu), canlı aktivite akışı |
| `/admin/support/errors/[id]` | Stack trace, maskeli istek gövdesi, aynı `request_id`'li aktivite, "Kullanıcı olarak bağlan" |
| `/admin/support/activity` | Filtrelenebilir aktivite tablosu (tenant/kullanıcı/tarih/durum) |
| `/admin/support/sessions` | Aktif + geçmiş destek oturumları, "Sonlandır" |
| `/admin/audit` | Admin denetim izi (mevcut `admin_audit_log`) |

**Bağlanma akışı**
1. "Kullanıcı olarak bağlan" → modal: kullanıcı seçimi + **sebep (zorunlu)**.
2. Step-up (TOTP) — mevcut `StepUpModal` yeniden kullanılır.
3. `POST /admin/support/sessions` → `support_access` token.
4. Yeni sekmede `/dashboard` açılır; token `authStore`'a **yalnız bellekte** yazılır
   (mevcut O1 deseni), `supportSession` alanı doldurulur.

**Destek bandı** (`SupportSessionBanner`) — tenant arayüzünün en üstünde, kırmızı, sabit:
> ⚠ DESTEK OTURUMU · `admin@run-erp.com` olarak `ayse@musteri.com` adına bağlısınız ·
> Kalan **24:13** · [Oturumu bitir]

Tenant'ın kendi kullanıcısı da oturum açıkken sarı bir bant görür:
> Destek ekibi şu anda hesabınıza bağlı (sebep: …).

---

## 8. Aşama 5 — Sertleştirme

- **Testler**
  - Maskeleme: parola/token içeren gövde `activity_log`'a maskeli yazılıyor.
  - Tenant izolasyonu: destek token'ıyla `X-Tenant-ID` değiştirilirse 403.
  - Yasaklı uçlar: destek token'ıyla parola değişimi 403.
  - Süre: `expires_at` sonrası istek 401; `DELETE` sonrası istek 401.
  - RBAC: `read_only` destek oturumu açamaz; step-up'sız 403.
  - Audit: her yazma `activity_log`'a `actor_type='support'` ile düşüyor.
- **Retention job:** `system_job` üzerinden aylık partition drop.
- **Runbook:** `docs/destek-portali/destek-runbook.md` — destek personeli için akış,
  yasaklar, KVKK notu.

---

## 8.5 Aşama 7 — Yapısal hata dökümü (destek personeli için)

Canlı kullanımda ortaya çıkan eksik: hata alan kullanıcı **kaydediliyordu** ama "hangi
alan, hangi kurala takıldı, kullanıcı ne gönderdi" bilgisi `error_message` alanına düz
JSON metni olarak sıkışıyor ve **hiçbir ekranda gösterilmiyordu**.

**Ölçülen durum (değişiklikten önce)**

| | |
|---|---|
| 422'de aktör (`actor_email`) | ✅ vardı — bağımlılıklar gövde doğrulamasından önce çalışıyor |
| İstek gövdesi (maskeli) | ✅ vardı |
| Alan bazlı döküm | ⚠️ ham JSON metni, sorgulanamaz |
| `error_code` (422) | ❌ boş |
| 422 yanıtında destek kodu | ❌ yok (FastAPI varsayılan handler'ı) |
| Ekranda gösterim | ❌ `/support/activity/{id}` ucu hiç çağrılmıyordu |

**Yapılanlar**

- `activity_log.error_detail` **JSONB** kolonu (migration `20260728_02`).
- `app/core/validation_errors.py` — Pydantic `detail` listesini normalize eder:
  `{field, location, rule, message, raw_message, input}`. Kural adları Türkçeleştirilir
  (`int_parsing` → "Tam sayıya çevrilemedi"), bilinmeyen kurallarda özgün mesaj kalır.
  İç içe yollar korunur (`lines[0].quantity`). **`input` değerleri maskelenir** — hassas
  bir alan doğrulamaya takılsa bile gönderilen değer yazılmaz.
- `RequestValidationError` handler — `detail` alanı **aynen korunur** (ön yüz onu okuyor,
  davranış değişmez); yalnız `request_id` + `error_code: VALIDATION_ERROR` eklenir.
- Başarısız girişlerde **denenen e-posta** kaydedilir (`request.state.attempted_email`);
  giriş gövdesi hâlâ hiç saklanmaz, parola hiçbir alana sızmaz.
- Ön yüz: `ActivityDetailPanel` — künye + maskeli gövde + "nerede takıldı" tablosu
  (alan · sorun · gönderilen değer). Aktivite listesinde satır açılınca, hata detayında
  ilişkili aktivite altında, konsolda ise destek kodu bağlantısıyla gösterilir.
  Destek kodu ile tek kayda gelindiğinde detay **otomatik açılır**.

### Canlı testte yakalanan 4 kusur (birim testler geçiyordu)

Bu maddeler yalnız çalışan yığına karşı test edilince ortaya çıktı; hepsi düzeltildi ve
regresyon testine bağlandı.

1. **`missing` kuralında `input`, eksik alanın değeri değil onu içeren NESNEnin tamamıydı.**
   Anlamsız bilgi + her eksik alan başına gövdenin tekrarlanması. → `_RULES_WITHOUT_INPUT`
   ile bu kurallarda `input` hiç yazılmıyor.
2. **`date_from_datetime_parsing` Türkçe eşleme listesinde yoktu** → İngilizce mesaja
   düşüyordu. Tarih/saat/ondalık/URL kuralları eklendi.
3. **En kritiği — çok alanlı hatalarda döküm TAMAMEN kayboluyordu.** 422 yanıt gövdesi
   `_MAX_ERROR_BODY_BYTES` sınırını aşıp kesiliyor, JSON ayrıştırılamıyor ve kayıt boş
   kalıyordu; oysa desteğin en çok ihtiyaç duyduğu durum tam olarak buydu (30 satırlık
   sipariş → 25 alan hatası). → Döküm artık **yanıt gövdesinden okunmuyor**;
   `validation_exception_handler` yapısal sonucu `request.state.validation_errors`'a
   bırakıyor, middleware oradan alıyor. Boyut sınırına bağımlılık ortadan kalktı.
   (Sınır yine de 4 KB → 16 KB yükseltildi: iş kuralı hatalarının bağlamı da kesilmesin.)
4. **`route_template` yanlıştı.** `scope["route"].path` bu sürümde iç router'a göreli
   geliyor (`/login`, `/enroll/confirm`) ve `@router.post("")` uçlarında boş kalıyordu →
   `entity_type` de boştu. → Şablon artık gerçek yoldan üretiliyor:
   `/api/v1/sales/orders/42` + `{"order_id": "42"}` → `/api/v1/sales/orders/{order_id}`.

**Canlı doğrulama:** 21/21 kontrol geçti (destek kodu, kullanıcı, alan bazlı döküm,
maskeleme, denenen e-posta, çok satırlı istek). Ekran görünümü tarayıcıda teyit edildi.

---

## 8.6 Aşama 8 — Hangi ekranda, hangi süreçte?

Destek personelinin ikinci sorusu: hata **hangi ekranda** alındı. Arka uç hatası yalnız
API yolunu bilir (`/api/v1/sales/orders`); ekran bilgisini yalnız tarayıcı bilir.

**Toplama**
- Ön yüz her isteğe `X-Screen-Path: window.location.pathname` başlığını ekler.
- `activity_log.screen_path` + `error_log.screen_path` (migration `20260729_01`).
- Başlık istemciden gelir → **doğrulanır**: yalnız tek `/` ile başlayan uygulama-içi
  yollar kabul edilir (`https://…`, `//host` reddedilir).

**Çözümleme** — `app/core/screen_catalog.py`
- Ekran adı menü kataloğundan (`navigation_catalog`), süreç adı modül segmentinden gelir.
- Adlar **kayda yazılmaz**, okuma anında çözülür: menü etiketi değişince eski kayıtlar
  da yeni adı gösterir.
- `section_root` etiketleri süreç adı olarak KULLANILMAZ — onlar ekran adıdır ve
  tutarsızdır ("Cari Listesi", "Satış Kokpiti"). Modül→süreç eşlemesi açıkça tanımlıdır.
- `/dashboard` kök rotası önek eşleşmesinden **çıkarılır**: aksi halde katalogda olmayan
  her yol yanlışlıkla "Genel Bakış" olarak raporlanırdı. Eşleşme yoksa alan boş kalır —
  bilmemek, yanlış bilgilendirmekten iyidir. Arayüz çözülmüş adın yanında ham yolu da
  gösterir (tahmin ile kesin bilgi ayırt edilebilsin).

**Ekranda**
- Hata listesine **Süreç** ve **Ekran** sütunları eklendi.
- Hata detayında şirket / süreç / ekran künyesi.
- **"<Ekran adı> ekranına bağlan"** aksiyonu: hatayı alan kullanıcı önseçili, sebep
  alanı hata künyesiyle önden dolu, oturum açılınca doğrudan hatanın alındığı ekran
  açılır (`supportHandoff.targetPath`). Hedef yol `safeTargetPath` ile süzülür —
  açık yönlendirme (open redirect) engellenir.

**Yan düzeltme:** step-up modalının metni "Yedekleme/Geri Yükleme" diye sabit yazılmıştı;
tablo yazma, admin yönetimi ve destek oturumu akışlarında yanıltıcıydı. Artık işlem adı
çağrı yerinden geliyor (`withStepUp(fn, "Destek oturumu açma")`).

---

## 9. Durum

| # | Aşama | Durum | Başlıca dosyalar |
|---|---|---|---|
| 0 | request-id + korelasyon | ✅ | `middlewares/request_context.py`, `main.py`, `utils/apiError.ts` |
| 1 | `activity_log` + middleware | ✅ | `models/activity_log.py`, `middlewares/activity_audit.py`, `core/masking.py` |
| 2 | `error_log` + yakalama + Sentry | ✅ (Sentry ön yüz hariç) | `models/error_log.py`, `services/error_log_service.py`, `core/observability.py`, `api/v1/client_errors.py`, `app/error.tsx` |
| 3 | Destek okuma API'leri | ✅ | `services/support_service.py`, `api/v1/support.py` |
| 4 | Destek oturumu | ✅ | `models/support_session.py`, `core/auth/support_tokens.py`, `services/support_session_service.py`, `api/deps.py` |
| 5 | Portal ön yüzü + bant | ✅ | `app/admin/(panel)/support/*`, `app/admin/(panel)/audit`, `features/support/*` |
| 6 | Testler + retention + runbook | ✅ | `tests/test_*`, `scripts/prune_support_logs.py`, `destek-runbook.md` |
| 7 | Yapısal hata dökümü | ✅ | `core/validation_errors.py`, `models/activity_log.py`, `main.py`, `features/support/components/ActivityDetailPanel.tsx` |
| 8 | Ekran/süreç + ekrana bağlan | ✅ | `core/screen_catalog.py`, `services/api.ts`, `support/errors/*`, `supportHandoff.ts` |

Testler: **387 backend testi yeşil** (request-id, aktivite denetimi, hata kaydı,
maskeleme, destek API yetkisi, destek oturumu, doğrulama dökümü, rota şablonu).
Ön yüz `tsc`, `eslint`, `next build` temiz.

**Veritabanı:** `20260728_01` üç tabloyu yaratır, `20260728_02` `error_detail` kolonunu
ekler. Açılışta `create_all` da çalıştığından migration'lar `has_table` / `IF NOT EXISTS`
guard'lıdır.

**Canlı doğrulama:** Aşama 0-6 çalışan yığında uçtan uca test edildi (26/26 kontrol),
Aşama 7 ayrıca 21/21 kontrolle doğrulandı ve ekran görünümü tarayıcıda teyit edildi.

---

## 10. Açık kalan küçük kararlar

- Saklama süreleri: `activity_log` 12 ay / `error_log` 6 ay önerildi — teyit gerek.
- Destek oturumu süresi: 30 dk önerildi.
- Sentry: kendi barındırılan mı, bulut mu? DSN boş bırakılırsa devre dışı kalır.
- `activity_log` gövde saklama: tam gövde mi, yalnız değişen alanlar mı? (Plan: tam gövde,
  maskeli, 8 KB sınırlı.)
