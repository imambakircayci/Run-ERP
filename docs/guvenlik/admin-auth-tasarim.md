# C1 — Admin Kimlik Doğrulama & Yetkilendirme Tasarımı (Seçenek B)

> **Bağlam:** [guvenlik-denetimi.md](guvenlik-denetimi.md) bulgusu **C1** (master anahtar
> tarayıcıya sızıyor) için kalıcı çözüm. Bu tasarım aynı zamanda **H4 (RBAC yok)**,
> **M2 (token iptali yok)** ve **L4 (audit log yok)** bulgularını da kapatır.
>
> **Kurtarma prosedürleri ayrı dosyada:** [admin-sifirlama-runbook.md](admin-sifirlama-runbook.md)
>
> Durum: TASARIM (kod henüz yazılmadı) · Tarih: 2026-07-25

---

## 1. Verilen kararlar (bu tasarımın temeli)

| Karar | Seçim |
|-------|-------|
| Kimlik doğrulama | **Parola + TOTP** (authenticator QR ile kurulum) |
| Roller | **super_admin / support_admin / read_only** |
| Tam kilitlenme kurtarma | **CLI break-glass (SYSTEM_API_KEY) + en az 2 super_admin politikası** |
| Günlük parola sıfırlama | **E-posta self-servis + panelden sıfırlama (ikisi de)** |
| Tenant'a genişletme | **Şimdilik sadece admin** — ama kod **modüler** yazılacak, sonra ERP kullanıcılarına taşınacak |
| `admin_tables` (tablo editörü) | **Kalsın: varsayılan salt-okunur + yazmada step-up + audit** |

---

## 2. Mimari genel bakış — "modüler, sonra tenant'a taşınabilir"

Amaç: bugün admin için yazdığımız parçalar yarın tenant kullanıcılarına kopyala-yapıştır
olmadan uygulanabilsin. Bu yüzden auth ilkellerini (primitive) **bağımsız modüller** olarak,
"kim olduğu"ndan (principal) soyutlanmış yazıyoruz.

```
app/core/auth/                 ← YENİ, yeniden kullanılabilir çekirdek (admin + tenant ortak)
  passwords.py                 ← hash/verify/güç (mevcut security.py'den taşınır)
  totp.py                      ← TOTP secret üret, QR/otpauth URI, kod doğrula (pyotp)
  backup_codes.py              ← tek kullanımlık yedek kod üret/doğrula (hash'li)
  tokens.py                    ← access/refresh üret, jti, rotation, doğrula
  revocation.py                ← Redis jti denylist (logout / iptal)
  rbac.py                      ← rol → izin (permission) eşlemesi + require_permission
  audit.py                     ← audit kaydı yazan tek servis (append-only)
  step_up.py                   ← hassas işlem öncesi yeniden-TOTP doğrulama

app/models/platform_admin.py        ← admin hesap tablosu (public şema)
app/models/admin_audit_log.py       ← audit tablosu (public şema)
app/api/v1/admin_auth.py            ← login / mfa / refresh / logout / şifre sıfırlama uçları
app/scripts/admin_cli.py            ← break-glass CLI (runbook bunu kullanır)
```

> **Neden principal soyutlaması?** `rbac.py`, `audit.py`, `totp.py` "admin" kelimesini
> bilmez; bir `Principal(id, role, scope)` alır. Tenant'a taşırken yalnızca tenant
> kullanıcısını aynı arayüze bağlarız; çekirdek değişmez.

---

## 3. Veri modeli

### 3.1 `platform_admins` (public şema — global, tenant'tan bağımsız)

```
id                uuid PK
email             text UNIQUE NOT NULL
full_name         text
hashed_password   text NOT NULL
role              text NOT NULL   -- 'super_admin' | 'support_admin' | 'read_only'
is_active         bool NOT NULL DEFAULT true

totp_secret_enc   text            -- ŞİFRELİ (DATA_ENCRYPTION_KEY ile; bkz. M4)
totp_enabled      bool NOT NULL DEFAULT false

failed_attempts   int  NOT NULL DEFAULT 0
locked_until      timestamptz
last_login_at     timestamptz
last_login_ip     text

password_reset_token_hash  text   -- hash'li, tek kullanımlık
password_reset_sent_at     timestamptz

invited_by        uuid            -- hangi super_admin davet etti
created_at        timestamptz NOT NULL DEFAULT now()
updated_at        timestamptz NOT NULL DEFAULT now()
```

### 3.2 `admin_backup_codes`

```
id            uuid PK
admin_id      uuid FK -> platform_admins(id) ON DELETE CASCADE
code_hash     text NOT NULL      -- yalnız hash saklanır
used_at       timestamptz        -- NULL ise kullanılmamış
created_at    timestamptz
```

### 3.3 `admin_audit_log` (append-only — asla UPDATE/DELETE)

```
id            bigserial PK
occurred_at   timestamptz NOT NULL DEFAULT now()
actor_id      uuid               -- hangi admin (NULL = break-glass/CLI)
actor_email   text               -- o anki e-posta (snapshot)
actor_ip      text
action        text NOT NULL      -- 'login.success','login.fail','tenant.disable',
                                 --  'table.row.update','admin.create','mfa.reset', ...
target_type   text               -- 'tenant','table_row','platform_admin',...
target_id     text
tenant_id     uuid               -- ilgiliyse hangi tenant
detail        jsonb              -- öncesi/sonrası, alanlar, sebep
```

> **Değiştirilemezlik:** Uygulama bu tabloya yalnız INSERT yapar. İleride DB rolü
> seviyesinde UPDATE/DELETE yetkisi kısılabilir (ikinci savunma).

### 3.4 Oturum / refresh — durum Redis'te
- Access token: kısa ömürlü JWT (**15 dk**), `type:"admin_access"`, `jti`, `role`, `sub`.
- Refresh token: JWT (**8 saat mutlak**), `type:"admin_refresh"`, `jti`.
- **Rotation:** her refresh'te yeni jti; eski jti Redis denylist'e.
- **Logout / iptal:** jti denylist'e yazılır → token anında geçersiz.

---

## 4. Kimlik doğrulama akışları

### 4.1 Kurulum (enrollment — one-time QR)
1. Bir `super_admin` panelden yeni admin davet eder (e-posta + rol).
2. Sistem **tek kullanımlık davet token'ı** üretir (24 saat), e-posta ile gönderir.
3. Admin linke tıklar → **parola belirler** → ekranda **TOTP QR** (otpauth URI) çıkar →
   authenticator'a okutur → ilk 6 haneli kodu girer (doğrulama).
4. Sistem **yedek kodları** (ör. 10 adet) bir kez gösterir → admin güvenli yere kaydeder.
5. `totp_enabled=true`, hesap aktif.

### 4.2 Günlük giriş
```
e-posta + parola  →  doğruysa  →  TOTP 6 haneli kod  →  admin access + refresh JWT
```
- Parola yanlışsa `failed_attempts++`; eşik (ör. 5) aşılırsa `locked_until` (ör. +15 dk).
- Başarılı girişte sayaç sıfır, `last_login_at/ip` güncellenir, audit'e `login.success`.
- Kullanıcı numaralandırmasını önlemek için hatalar jenerik.

### 4.3 Step-up (hassas işlem öncesi yeniden doğrulama)
Tenant silme, `admin_tables` yazma/silme, başka admin'i yönetme gibi işlemlerden **önce**
authenticator kodu **tekrar** istenir. Backend `step_up.py` ile son N dakikada step-up
yapılmış mı kontrol eder; yapılmadıysa 403 + "step-up gerekli".

### 4.4 Çıkış / iptal
Logout → access+refresh jti denylist'e. Şüpheli durumda super_admin bir admin'in **tüm**
oturumlarını iptal edebilir (o admin'in tüm aktif jti'leri).

---

## 5. Roller ve yetki (RBAC)

| Yetenek | read_only | support_admin | super_admin |
|---------|:---:|:---:|:---:|
| Tenant/kayıt **görüntüle** | ✅ | ✅ | ✅ |
| `admin_tables` **oku** | ✅ | ✅ | ✅ |
| `admin_tables` **yaz/sil** (step-up) | ❌ | ✅ | ✅ |
| e-Belge atama/ayar | ❌ | ✅ | ✅ |
| Tenant durumu (aktif/pasif) | ❌ | ✅ | ✅ |
| Tenant **oluştur/sil** | ❌ | ❌ | ✅ |
| Admin **oluştur/rol değiştir/devre dışı** | ❌ | ❌ | ✅ |
| Başka admin'in MFA/parola sıfırla | ❌ | ❌ | ✅ |

- Backend'de merkezi `require_permission("...")` bağımlılığı; **frontend menü süzmesi tek
  başına yeterli değil**, asıl kontrol sunucuda.
- Her hassas uç ayrıca step-up + audit ister.

---

## 6. `admin_tables` sertleştirme (karar: kalsın + salt-okunur varsayılan)
- GET (oku) uçları: her rol (yetkiye göre).
- PUT/POST/DELETE (yaz/sil): yalnız `support_admin`+ **ve** step-up **ve** audit kaydı zorunlu.
- Her yazma işlemi `admin_audit_log`'a öncesi/sonrası değerle yazılır.

---

## 7. Break-glass ve bootstrap (kurtarmanın kökü)
- **Bootstrap:** İlk `super_admin` yokken, `admin_cli.py` (SYSTEM_API_KEY ile korunur, yalnız
  sunucu içinden çalışır) ilk super_admin'i oluşturur.
- **Break-glass:** Tam kilitlenmede aynı CLI parola/MFA sıfırlar. Detaylı adımlar:
  [admin-sifirlama-runbook.md](admin-sifirlama-runbook.md).
- **Politika:** Her zaman **en az 2 super_admin** bulunur (biri kilitlenirse diğeri kurtarır;
  CLI yalnız gerçek felaket için).
- `SYSTEM_API_KEY` böylece **tarayıcıdan tamamen çıkar**, yalnız sunucu-içi acil kola dönüşür.

---

## 8. Aşamalı uygulama planı (her aşama bağımsız + geri alınabilir)

> Genel geri-alma: her aşama ayrı commit + ayrı deploy; sorunda `git revert` veya önceki
> Docker imaj etiketini redeploy. DB migration'ları **additive** (yeni tablo) → geri alma
> güvenli. Değişiklikten önce `pg_dump` (bkz. runbook).

**Aşama 1 — Çekirdek + veri modeli (kullanıcıya görünmez)**
`app/core/auth/*` modülleri, `platform_admins`+`admin_backup_codes`+`admin_audit_log`
migration'ları, `admin_cli.py` (bootstrap + break-glass). Henüz eski akış çalışmaya devam eder.

**Aşama 2 — Yeni admin auth uçları + çift kabul**
`admin_auth.py` (login/mfa/refresh/logout/şifre sıfırlama). `verify_system_api_key`
geçici olarak **hem** yeni admin JWT'yi **hem** ham anahtarı kabul eder (kill-switch:
`ADMIN_ACCEPT_RAW_KEY`, varsayılan `true`). Hiçbir şey bozulmaz.

**Aşama 3 — RBAC + step-up + audit uçlara bağlanır**
`require_permission` + step-up + audit tüm admin uçlarına eklenir. `admin_tables` yazma
salt-okunur/step-up davranışına geçer.

**Aşama 4 — Frontend yeni akışa geçer**
Login sayfası: e-posta+parola+TOTP. `adminApi.ts` `Authorization: Bearer <admin JWT>`
gönderir. `adminStore` ham anahtarı **saklamaz**. Admin yönetimi + audit görüntüleme ekranları.

**Aşama 5 — Kilitleme + rotasyon**
Prod'da doğrulandıktan sonra `ADMIN_ACCEPT_RAW_KEY=false` → tarayıcıdan ham anahtar kesilir.
`SYSTEM_API_KEY` rotasyona sokulur (e-Belge verisini etkilemez; şifreleme JWT_SECRET_KEY'den
türüyor — M4). Ayrı `DATA_ENCRYPTION_KEY` devreye alınır (M4 ile birlikte).

---

## 9. Doğrulama planı (her aşamada)
- A1: migration'lar temiz uygulanıp geri alınabiliyor mu? CLI bootstrap ilk super_admin'i açıyor mu?
- A2: Yeni admin JWT ile uç 200; eski ham anahtar hâlâ 200 (çift kabul).
- A3: read_only yazamıyor (403); support_admin step-up'sız yazamıyor; audit kaydı düşüyor mu?
- A4: Panel tüm sekmeleri JWT ile çalışıyor; `sessionStorage`'da ham anahtar **yok**.
- A5: Tarayıcıdan ham anahtar 401/403; rotasyon sonrası eski anahtar red, yeni anahtar CLI'da geçerli.

---

## 10. Tenant'a genişletme (sonraki tur — şimdi sadece tasarım notu)
`app/core/auth/*` principal-soyut yazıldığı için, tenant kullanıcılarına MFA/RBAC/audit
eklemek şunu gerektirir: (1) tenant `users` tablosuna `totp_secret_enc`, `totp_enabled`
alanları; (2) tenant audit tablosu (tenant şemasında); (3) tenant rol/izin tanımları
(mevcut `row_acl` alanı burada gerçek anlam kazanır). Çekirdek modüller **değişmez**.
