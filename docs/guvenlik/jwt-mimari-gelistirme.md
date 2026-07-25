# JWT Mimarisi — Mevcut Durum Analizi & Geliştirme Yol Haritası

> **Bağlam:** [guvenlik-denetimi.md](guvenlik-denetimi.md) bulgusu **M2 (token iptali yok)**
> için kalıcı çözüm ve tenant kullanıcı oturum güvenliğinin genel sertleştirilmesi.
> Admin tarafı ([admin-auth-tasarim.md](admin-auth-tasarim.md)) bu olgunluğa C1 ile
> zaten ulaştı; bu doküman **aynı çekirdeği tenant kullanıcılarına taşır**.
>
> Durum: **UYGULANDI — Aşama 1–5 tamamlandı** (Aşama 6 opsiyonel/ertelendi) · Tarih: 2026-07-25
>
> Dört hedef de kapandı; özet **§7 sonu**. Kararlar **§6**'da kilitli. Deploy hatırlatmaları §7 sonunda.

---

## 1. Amaç

Tenant kullanıcı JWT oturumunu, admin tarafında zaten çalışan olgunluk seviyesine
çıkarmak. Kullanıcı tarafından seçilen dört hedef:

1. **Gerçek logout + token iptali** — çalınan/çıkış yapılan token'lar sunucudan geçersiz.
2. **XSS'e karşı güvenli depolama** — refresh token `HttpOnly` cookie'de.
3. **Tüm oturumları kapat / şifre değişince otomatik iptal** — toplu oturum düşürme.
4. **Standart / olgunluk sertleştirmesi** — claim'ler, katı doğrulama, kısa ömür, anahtar ayrımı.

Kapsam kararı: **önce bu doküman** (tasarım). Kod, §7 aşamalarıyla ayrı ayrı onaylanıp yazılır.

---

## 2. Mevcut durum — iki ayrı JWT sistemi

| | **Tenant Kullanıcı JWT** | **Admin (Platform) JWT** |
|---|---|---|
| Kaynak | `core/security.py`, `services/auth_service.py` | `core/auth/tokens.py` |
| Algoritma | HS256 (simetrik) | HS256 (simetrik) |
| Token türleri | access (120 dk) + refresh (7 gün) | access (15 dk) + refresh (8 sa) + challenge (5 dk) |
| `jti` (benzersiz id) | ❌ yok | ✅ var |
| Sunucu tarafı iptal | ❌ yok | ✅ Redis denylist (`core/auth/revocation.py`) |
| Refresh rotation | kısmi (yeni üretir, eskiyi iptal **etmez**) | var + jti iptali |
| MFA / TOTP | ❌ yok | ✅ + step-up |
| Standart claim | yalnız `exp` | `exp` + `jti` (+ `role`) |
| Frontend depolama | `localStorage` (access + refresh) | `sessionStorage` |
| Logout sunucu tarafı | ❌ no-op (`auth.py:136`) | ✅ jti iptal |

**Sonuç:** Admin tarafı iyi tasarlanmış ve `core/auth/*` modülleri bilerek
"principal soyutlaması" üzerine kurulmuş — yani `tokens.py` / `revocation.py` / `step_up.py`
"admin" kelimesini bilmez, bir `Principal(id, role, ...)` alır. Bu, tenant tarafına
taşımayı **kopyala-yapıştır olmadan** mümkün kılar. Asıl teknik borç tenant kullanıcı JWT'sinde.

---

## 3. Tespit edilen zayıflıklar (tenant kullanıcı JWT)

| # | Zayıflık | Kanıt | Risk |
|---|----------|-------|------|
| Z1 | **Sunucu tarafı iptal yok — logout sahte** | `api/v1/auth.py:136-141` (no-op) | Çalınan access 120 dk, refresh **7 gün** durdurulamaz |
| Z2 | **Refresh rotation'da reuse detection yok** | `auth_service.py:69-96` — yeni refresh üretir, eskisi geçerli kalır | Çalınan refresh 7 gün sınırsız access üretir; hırsızlık tespit edilemez |
| Z3 | **Token'lar `localStorage`'da** | `authStore.ts:44-52` | Herhangi bir XSS ikisini de sızdırır |
| Z4 | **Şifre değişimi/reset eski token'ları geçersiz kılmaz** | `token_version` yok | Ele geçirme sonrası şifre değişse bile saldırgan token'ı çalışır |
| Z5 | **Uzun access ömrü (120 dk)** | `config.py:33` | İptal yokken pencere çok geniş |
| Z6 | **Standart claim eksik** | `security.py:34-55` — yalnız `exp`; `decode` `require/leeway/aud/iss` doğrulamıyor | Zayıf doğrulama, anahtar rotasyonu (`kid`) yok |
| Z7 | **Tek `JWT_SECRET_KEY` her iki sistemi imzalıyor** | `security.py` + `tokens.py` aynı sır | Tek eksik `type` kontrolü iki dünyayı karıştırabilir |

---

## 4. Hedef mimari

### 4.1 İlke: tenant JWT'sini `core/auth/*` çekirdeğine bağla

Yeni bir sistem kurmak yerine, admin için yazılmış çekirdeği tenant kullanıcısına uyarla:

```
core/auth/tokens.py        → tenant access/refresh de buradan üretilsin (jti + rotation)
core/auth/revocation.py    → jti denylist tenant için de kullanılsın (prefix ayrı)
core/security.py           → mevcut create_* fonksiyonları çekirdeğe delege eder (geri uyum)
```

> `core/security.py`'daki `create_access_token/create_refresh_token/decode_token` imzaları
> korunur; içleri çekirdeğe yönlendirilir. Böylece çağıran kod kırılmaz, davranış sertleşir.

### 4.2 Dört hedefin karşılığı

**Hedef 1 — Gerçek logout + iptal (Z1, Z2)**
- Her tenant access/refresh token'ı `jti` taşır.
- `logout` → refresh'in `jti`'sini Redis denylist'e yazar (kalan TTL kadar).
- `get_current_user` → access `jti` denylist'te mi kontrol eder.
- Refresh rotation: her `/refresh`'te eski refresh `jti` iptal edilir. **Reuse detection:**
  iptal edilmiş bir refresh tekrar gelirse → o kullanıcının tüm oturumları düşürülür
  (token ailesi/version bump — Hedef 3 mekanizması).

**Hedef 2 — XSS'e karşı güvenli depolama (Z3)**
- **Refresh token** artık response gövdesinde değil, `Set-Cookie: HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth/refresh` ile döner.
- **Access token** kısa ömürlü olarak bellekte/`sessionStorage`'da (JS erişir, `Authorization` header'a koyulur). *(Alternatif: access de cookie — bkz. §6 K2.)*
- `/refresh` cookie'den okur; gövdeden `refresh_token` alma kaldırılır (geçiş süresi hariç).
- CSRF: SameSite + refresh endpoint'inin yalnız cookie kabul etmesi + gerekiyorsa çift-submit token.

**Hedef 3 — Toplu iptal / şifre değişince (Z4)**
- `users` tablosuna `token_version int NOT NULL DEFAULT 0` (veya `sessions_valid_after timestamptz`).
- Token payload'a `tv` (token_version) claim eklenir.
- `get_current_user` → payload `tv` == kullanıcının güncel `token_version` değilse reddet.
- Şifre değişimi / reset / "tüm cihazlardan çık" → `token_version += 1` → tüm eski token'lar tek hamlede ölür (Redis'e dokunmadan, DB kontrolüyle).

**Hedef 4 — Standart sertleştirme (Z5, Z6, Z7)**
- Claim seti: `sub, tenant_id, email, type, jti, tv, iat, nbf, exp, iss, aud`.
- `decode` → `require=["exp","iat","sub","type"]`, `audience`, `issuer`, küçük `leeway`.
- Access ömrü **120 → 15–30 dk** (rotation devrede olduğundan sorunsuz).
- **Ayrı imzalama sırrı:** `JWT_USER_SECRET_KEY` vs admin için ayrı sır; `kid` header ile
  anahtar rotasyonuna hazır. *(Geriye uyum: geçişte iki sırla da doğrulama — bkz. §6 K3.)*

---

## 4.5 Seçilen model — Hibrit "kısa ömürlü access + kesintisiz yenileme" (KİLİTLENDİ)

> Kullanıcı hedefleri: (1) oturum güvenliğini en üst düzeye çıkarmak, dış saldırılara
> dayanıklılık; (2) token süresi dolunca **oturum kapanmasın, aktif kullanıcının işi
> yarıda kesilmesin**. Bu iki hedef çelişmiyor: oturum ömrü ≠ access ömrü.

**Karar: allowlist DEĞİL, hibrit denylist.** Her istekte Redis'e bağımlı allowlist
(sunucu-tarafı oturum) güvenli ama Redis'i tek hata noktası yapar → tenant trafiğinde
Redis düşerse tüm müşteriler çıkar. Bunun yerine: imzalı kısa-ömürlü JWT (hızlı yol) +
Redis **denylist** (yalnız iptaller) + DB `token_version` (Redis'e bağımsız toplu iptal).
"App sunucusundan geldiğini doğrula" fikri tarayıcı istemcisi için uygulanamaz (tarayıcıya
inen sır gizli değildir); onun gerçek karşılığı **HttpOnly cookie + SameSite** ile
token'ı çalınamaz/başka-origin'de-kullanılamaz yapmaktır. (İleride kritik olursa BFF/DPoP.)

### Kilitlenen oturum ömrü politikası

| Parametre | Değer | Gerekçe |
|-----------|-------|---------|
| **Access token ömrü** | **15 dk** | Çalıntı access penceresi dar; sessiz yenileme sık ama görünmez |
| **Idle (hareketsizlik) timeout** | **60 dk** | 60 dk hiç istek yoksa refresh expire → yeniden login |
| **Absolute (mutlak) tavan** | **24 saat** | Aktif olsa bile 24 saat sonra yeniden login |
| Refresh rotation | her `/refresh`'te | Eski refresh iptal + reuse detection |

### "İş yarıda kesilmesin" nasıl garanti edilir

- **Reaktif yenileme (mevcut, `api.ts:55`):** istek 401 alır → arka planda refresh →
  yeni access ile **aynı istek otomatik tekrarlanır**. `refreshPromise` ile eşzamanlı
  isteklerde **tek** yenileme yapılır (single-flight, zaten kurulu).
- **Proaktif yenileme (eklenecek):** access dolmadan ~1 dk önce zamanlayıcı sessizce
  yeniler → istekler 401'e hiç düşmez, sıfır gecikme.
- **Sayfa yenileme / yeni sekme:** access bellekte yoksa `HttpOnly` refresh cookie ile
  otomatik re-auth → kullanıcı şifre girmeden devam eder (idle/absolute tavan içindeyse).

### Bu modelin kestiği saldırılar

| Katman | Kesilen saldırı |
|--------|-----------------|
| Kısa ömürlü access (15 dk) | Çalıntı access'in kullanım penceresi |
| Refresh = HttpOnly + Secure + SameSite=Strict cookie | XSS ile token çalma, CSRF, cross-site replay |
| Rotation + reuse detection | Refresh token hırsızlığı (çalındığı anlaşılır → aile düşer) |
| Redis denylist (jti) | Şüpheli oturumu anında kapatma |
| `token_version` (DB) | Şifre değişimi / "tüm cihazlardan çık" (Redis'e bağımsız) |
| Katı `decode` (aud/iss/exp/nbf) | Token forgery / yanlış hedef |

---

## 5. Etkilenen bileşenler (kod yazılınca)

**Backend**
- `core/config.py` — yeni ayarlar: kısalan `ACCESS_TOKEN_EXPIRE_MINUTES`, `JWT_ISSUER`, `JWT_AUDIENCE`, (opsiyon) ayrı sır.
- `core/auth/tokens.py` — tenant token üreteçleri (`create_user_access/refresh`), `tv` claim.
- `core/auth/revocation.py` — tenant prefix (`user:revoked:`).
- `core/security.py` — çekirdeğe delege + sıkı `decode`.
- `services/auth_service.py` — login/refresh: jti + rotation + reuse detection + `tv`.
- `api/v1/auth.py` — `logout` gerçek iptal; `/refresh` cookie okuma; `Set-Cookie`.
- `api/deps.py` — `get_current_user`: jti denylist + `tv` kontrolü.
- `models/user.py` + migration — `token_version`.
- `api/v1/users.py` (veya ilgili) — "tüm oturumları kapat" ucu; şifre değişiminde `tv` bump.

**Frontend**
- `services/api.ts` — refresh artık cookie ile; gövdeden `refresh_token` kaldır; access `sessionStorage`.
- `features/auth/store/authStore.ts` — refresh'i `localStorage`'dan çıkar.

**Test/Doküman**
- Mevcut auth testleri (login/refresh/logout) güncellenir; reuse-detection ve `tv` için yeni testler.
- `guvenlik-denetimi.md` M2 → "kapatıldı" güncellenir.

---

## 6. Onay bekleyen açık kararlar

> Kod yazmadan önce bu kararları birlikte netleştirelim. Her biri aşama planını etkiler.

| # | Karar | Seçenekler | Ön öneri |
|---|-------|-----------|----------|
| **K1** | Refresh depolama | (a) HttpOnly cookie · (b) mevcut gövde+localStorage kalsın, sadece iptal ekle | ✅ **KİLİTLENDİ: (a) cookie** (web) + gövde (mobil) — Aşama 4'te uygulandı |
| **K2** | Access depolama | (a) `sessionStorage` + header · (b) access de HttpOnly cookie (tam cookie mimarisi) | ✅ **KISMÎ:** access şimdilik localStorage + header; sessionStorage'a taşıma ertelendi |
| **K3** | İmzalama sırrı | (a) tek sır kalsın (`type` ile ayrım yeter) · (b) kullanıcı/admin ayrı sır + `kid` | **(b)** ama düşük öncelik; ayrı aşamada |
| **K4** | Toplu iptal mekaniği | (a) `token_version` (DB int) · (b) `sessions_valid_after` (timestamp) · (c) Redis oturum listesi | ✅ **KİLİTLENDİ: (a) token_version** (Aşama 3'te uygulandı) |
| **K5** | Access ömrü | 15 / 30 / 60 dk | ✅ **KİLİTLENDİ: 15 dk** (+ idle 60 dk, absolute 24 sa — bkz. §4.5) |
| **K6** | Geçiş / geri uyum | Yayılmış eski 7-günlük refresh token'lar ne olacak? (a) grace period çift-doğrulama · (b) tümünü geçersiz kıl (herkes yeniden login) | ✅ **ÇÖZÜLDÜ: (a) yapısal grace** — cookie+gövde çift okuma sayesinde eski token bir sonraki login'e kadar çalışır; zorunlu çıkış yok (Aşama 4) |
| **K7** | Mobil/3. parti istemci | Cookie'yi kullanamayan istemci var mı? | ✅ **NETLEŞTİ:** Şu an yok; **mobil uygulama gelecek** ve aynı API'yi kullanacak. → refresh taşıması **esnek**: web=HttpOnly cookie, mobil=response body + güvenli depo (Keychain/Keystore). jti/iptal/token_version katmanı taşımadan bağımsız çalışır. |

---

## 7. Aşamalı uygulama planı (onay sonrası)

> Her aşama bağımsız test edilebilir ve tek başına deploy edilebilir. Sıra, riski en
> aza indirip en yüksek güvenlik kazancını öne alacak şekilde dizildi.

**Aşama 0 — Kararların kilitlenmesi (§6).** Kod yok; K1–K7 yanıtlanır, doküman güncellenir.

**Aşama 1 — jti + sunucu tarafı iptal (Hedef 1a). ✅ TAMAMLANDI (2026-07-25)**
Tenant token'larına `jti`; `get_current_user` denylist kontrolü; `logout` gerçek iptal.
*Kazanç:* logout artık gerçek. *Risk:* düşük (mevcut akış korunur).
- `core/security.py`: access/refresh token'lara `jti` + `user_access/refresh_ttl_seconds()`.
- `core/auth/revocation.py`: `revoke_user_jti` / `is_user_revoked` (`user:revoked:` ad alanı, **fail-open**).
- `api/deps.py`: `get_current_user` denylist kontrolü + `request.state.access_payload`.
- `services/auth_service.py`: `refresh` denylist kontrolü + `AuthService.logout` (access+refresh iptali).
- `api/v1/auth.py`: `/logout` artık jti iptal ediyor; `schemas/auth.py` `LogoutRequest`.
- Frontend `authApi.ts`: logout refresh token'ı gönderiyor.
- Test: `tests/test_auth_token_revocation.py` (11 test, Redis'siz fake ile) yeşil.
- **Geçiş notu:** jti taşımayan eski token'lar `is_user_revoked(None)=False` ile kabul
  edilir → mevcut oturumlar deploy'da kırılmaz (K6 kararı Aşama 4'e ertelendi).

**Aşama 2 — Refresh rotation + reuse detection (Hedef 1b). ✅ TAMAMLANDI (2026-07-25)**
`/refresh`'te eski jti iptali; iptal edilmiş refresh tekrarında oturum ailesi düşürme.
- `auth_service.py` `refresh`: her yenilemede eski jti **revoke** + kısa **grace** işareti.
- Reuse detection: iptal edilmiş refresh tekrar gelirse → grace penceresi dışındaysa
  **hırsızlık** → `token_version++` (tüm oturumlar düşer); grace içindeyse (çok sekmeli
  eşzamanlı yenileme) benign 401, nuke yok.
- `revocation.py`: `mark_rotation_grace` / `in_rotation_grace` (`user:rotgrace:` ad alanı).
- `config.py`: `REFRESH_REUSE_GRACE_SECONDS=10`. Redis yoksa rotation atlanır (fail-open).
- **Bilinen sınır:** grace içinde ikinci sekmenin yenilemesi 401 alıp o sekmede çıkışa
  yol açabilir (güvenlik tavizi yok). Tam çözüm sekmeler arası tek-yenileme / BFF (sonraki).

**Aşama 3 — `token_version` + toplu iptal (Hedef 3). ✅ TAMAMLANDI (2026-07-25)**
`users.token_version` kolonu; `tv` claim + kontrol; şifre değişimi/reset'te bump;
"tüm oturumları kapat" ucu. *Kazanç:* Z4 kapanır.
- `models/user.py` `token_version` + `tenant_schema_sync_service.py` ALTER (tüm şemalar).
- `login`/`refresh` token'ları `tv` taşır; `get_current_user` + `refresh` `tv` uyuşmazlığında reddeder.
- `user_service.change_password` + `security_service.reset_password`: `token_version++`.
- `POST /api/v1/users/me/change-password`: bump sonrası **taze token döner** (mevcut oturum ayakta).
- `POST /api/v1/users/me/logout-all-sessions`: diğer tüm oturumları kapatır, taze token döner.
- Frontend: `userApi.ts` (`changeMyPassword` token döndürür + `logoutAllSessions`); change-password
  sayfası taze token'ları `setAuth` ile saklar. **UI:** "tüm oturumları kapat" düğmesi henüz
  bir ekrana bağlanmadı (API hazır — güvenlik ayarları sayfasına eklenebilir).
- Test: `test_auth_token_revocation.py` toplam **17 test** (rotation, grace/nuke, tv) yeşil.
- **Geçiş notu:** `tv` taşımayan eski token'lar kabul edilir (deploy'da oturum kırılmaz).

**Aşama 4 — HttpOnly cookie geçişi (Hedef 2). ✅ TAMAMLANDI (2026-07-25)**
Refresh web'de `HttpOnly + Secure + SameSite` cookie'ye taşındı; mobil/eski istemci gövdede alır.
- `api/auth_cookies.py`: `is_web_client` (`X-Client-Type: web`), `set/clear_refresh_cookie`,
  `read_refresh_token` (cookie→gövde), `finalize_token_response` (web'de cookie + gövdeyi boşalt).
- Token üreten 4 uç (`/auth/login`, `/auth/refresh`, `/users/me/change-password`,
  `/users/me/logout-all-sessions`) web'de cookie set eder; `/auth/refresh` ve `/auth/logout`
  refresh'i cookie'den okur, logout cookie'yi temizler.
- `config.py`: `COOKIE_SECURE=False` (dev), `COOKIE_SAMESITE=lax`, `REFRESH_COOKIE_PATH=/api/v1`.
  **PROD: `COOKIE_SECURE=true` (HTTPS) env ile.**
- Frontend: `api.ts` (`withCredentials` + `X-Client-Type: web`; refresh cookie ile, gövde
  boş kabul); `authStore` refresh'i artık localStorage'a **yazmaz** (eski kaydı temizler),
  `hydrate` yalnız access+tenant ister.
- CORS zaten `allow_credentials=True` + spesifik origin → same/cross-origin sorunsuz.
- **K6 geçişi yapısal olarak zarafetle çözüldü:** deploy sonrası eski localStorage refresh
  gövde modunda çalışmaya devam eder; ilk başarılı login/refresh cookie'yi kurunca istemci
  gövde saklamayı bırakır. **Zorunlu yeniden-login YOK.**
- Test: `test_auth_token_revocation.py` cookie helper testleri dahil **21 test** yeşil.
- **Not:** Access token hâlâ localStorage'da (kısa ömürlü); sessionStorage'a taşıma opsiyonel,
  Aşama 5 kapsamı dışı bırakıldı (düşük risk/getiri).

**Aşama 5 — Standart claim + kısa ömür + sıkı decode (Hedef 4 / Z5, Z6). ✅ TAMAMLANDI (2026-07-25)**
`iat/nbf/iss/aud` claim'leri + katı `decode`; access ömrü 120 → 15 dk.
- `security.py`: token'lara `iat/nbf/iss/aud`; `decode_token` `leeway` + `require:["exp"]` +
  iss/aud eşleşmesi. **Geçiş toleransı:** iss/aud yalnız token'da **varsa** doğrulanır →
  Aşama 5 öncesi token'lar kabul (deploy'da oturum kırılmaz). `exp/nbf/iat` PyJWT ile otomatik.
- `config.py`: `ACCESS_TOKEN_EXPIRE_MINUTES=15`, `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_LEEWAY_SECONDS=10`.
- Admin akışı ayrı `core/auth/tokens.decode` kullandığından etkilenmez.
- Test: `test_auth_token_revocation.py` iss/aud/legacy/expired dahil **27 test** yeşil.
- **Not:** `ACCESS_TOKEN_EXPIRE_MINUTES` env ile override edilirse (dağıtımda 120 zorlanıyorsa)
  15 dk etkin olmaz — env kontrol edilmeli.

**Aşama 6 (opsiyonel) — Ayrı sır + `kid` (Z7, K3). ⏳ ERTELENDİ**
Kullanıcı/admin ayrı imzalama sırrı, anahtar rotasyonu altyapısı. Düşük öncelik; istenirse yapılır.

---

## ✅ Dört hedef de tamamlandı (Aşama 1–5)

| Hedef | Aşama | Durum |
|-------|-------|-------|
| Gerçek logout + token iptali | 1–2 | ✅ jti denylist + rotation + reuse detection |
| Tüm oturumları kapat / şifre değişince | 3 | ✅ token_version + logout-all ucu |
| XSS'e karşı güvenli depolama | 4 | ✅ refresh HttpOnly cookie (web) / gövde (mobil) |
| Standart/olgunluk sertleştirmesi | 5 | ✅ iss/aud/iat/nbf + katı decode + 15 dk access |

**Deploy hatırlatmaları:** (1) PROD `COOKIE_SECURE=true`; (2) `ACCESS_TOKEN_EXPIRE_MINUTES`
env'i 15'i ezmesin; (3) `token_version` kolonu startup sync ile otomatik eklenir.
**Kalan UI işi:** "tüm oturumları kapat" düğmesi bir güvenlik ayarları ekranına bağlanacak.

---

## 8. Doğrulama / kabul kriterleri

- [ ] Logout sonrası eski access **ve** refresh 401 döner.
- [ ] Çalınan (iptal edilmiş) refresh tekrar kullanılınca tüm oturum düşer.
- [ ] Şifre değişiminden sonra eski token'lar 401.
- [ ] "Tüm oturumları kapat" tüm cihazları düşürür.
- [ ] Refresh token JS'ten (`document.cookie`/`localStorage`) okunamaz.
- [ ] Access ömrü ≤ 30 dk; rotation ile kullanıcı deneyimi bozulmadan çalışır.
- [ ] `decode` süresi geçmiş/yanlış `aud`/`iss` token'ı reddeder.
- [ ] Mevcut auth test suite yeşil + yeni senaryolar eklendi.

---

## 9. Referanslar

- [admin-auth-tasarim.md](admin-auth-tasarim.md) — taşınacak çekirdeğin (C1) tasarımı
- [guvenlik-denetimi.md](guvenlik-denetimi.md) — M2 (token iptali) bulgusu
- Kod: `core/security.py`, `services/auth_service.py`, `api/deps.py`, `core/auth/tokens.py`,
  `core/auth/revocation.py`, `ERP-Frontend/src/services/api.ts`, `.../auth/store/authStore.ts`
