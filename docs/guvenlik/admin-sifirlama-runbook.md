# Admin Sıfırlama & Kurtarma Runbook'u

> **Amaç:** Bir admin/super_admin erişimini kaybettiğinde **adım adım** ne yapılacağı.
> Panik anında açılıp izlenecek operasyonel doküman. Tasarım: [admin-auth-tasarim.md](admin-auth-tasarim.md).
>
> ⚠️ Bu runbook, tasarımdaki CLI ve uçlar **uygulandıktan sonra** geçerlidir.
> Kod yazıldıkça komutlar bu dosyada kesinleştirilecek. Durum: TASLAK.

---

## 0. Temel kavramlar (önce oku)

- **Yetki hiyerarşisi:** `super_admin` diğer tüm admin'leri sıfırlayabilir. `support_admin`
  ve `read_only` **kimseyi** sıfırlayamaz — onları bir super_admin veya self-servis
  (e-posta) kurtarır.
- **En az 2 super_admin politikası:** Her zaman ≥2 super_admin olmalı. Biri kilitlenirse
  diğeri kurtarır; CLI break-glass yalnız **ikisi birden** kilitlenince kullanılır.
- **Break-glass CLI:** Yalnız sunucuya erişimi olan kişi çalıştırır; `SYSTEM_API_KEY`
  gerektirir; her çağrısı `admin_audit_log`'a `actor_id=NULL` (break-glass) olarak düşer.
- **Komutların çalıştığı yer:** Tüm CLI komutları backend konteyneri **içinde** çalışır:
  ```bash
  docker compose exec backend python -m app.scripts.admin_cli <komut> [seçenekler]
  ```
  `SYSTEM_API_KEY` konteynerin `.env`'inden okunur; ekstra girmeye gerek yok
  (isteğe bağlı `--confirm` ile teyit istenir).

---

## Senaryo hızlı seçici

| Durum | Git |
|-------|-----|
| Parolamı unuttum (authenticator'ım var) | [S1](#s1) |
| Authenticator'ımı kaybettim (parolam var) | [S2](#s2) |
| Hem parola hem authenticator gitti (tek admin) | [S3](#s3) |
| **Tüm super_admin'ler kilitlendi (felaket)** | [S4](#s4) |
| Bir admin ele geçirildi / işten ayrıldı | [S5](#s5) |
| Hiç admin yok — ilk kurulum (bootstrap) | [S6](#s6) |
| Yedek kodlarımı kaybettim | [S7](#s7) |

---

<a id="s1"></a>
## S1 — Parola unutuldu (authenticator elde)

**Kim:** herhangi bir admin, kendisi. **Yetki:** self-servis.

1. Admin giriş sayfasında **"Parolamı unuttum"** → e-posta gir.
2. Sistem, e-posta kayıtlıysa **tek kullanımlık sıfırlama linki** gönderir (jenerik mesaj).
3. Linke tıkla → **yeni parola** belirle → **authenticator 6 haneli kodu** gir (MFA hâlâ zorunlu).
4. Giriş yap. Audit'e `password.reset.self` düşer.

**Alternatif (panelden):** Bir super_admin, ilgili admin için panelden "Parola sıfırla"
→ yeni tek kullanımlık davet/sıfırlama linki gönderir. (Karar: ikisi de açık.)

**Doğrulama:** Yeni parola + TOTP ile giriş başarılı; eski parola artık geçersiz.

---

<a id="s2"></a>
## S2 — Authenticator kaybedildi (parola elde)

**Kim:** admin. **Yetki:** yedek kod (self) **veya** super_admin.

**Yol A — Yedek kod ile (self-servis):**
1. Giriş: e-posta + parola → TOTP ekranında **"Yedek kod kullan"**.
2. Kurulumda verilen **tek kullanımlık yedek kodlardan** birini gir → giriş yapılır.
3. Giriş sonrası **hemen** Ayarlar → "Authenticator'ı yeniden kur" → yeni QR okut → yeni
   yedek kodlar üret (eskiler geçersiz olur).

**Yol B — super_admin sıfırlar (yedek kod da yoksa):**
1. Bir super_admin: panel → Admin yönetimi → ilgili admin → **"MFA sıfırla"** (kendi step-up'ı ile).
2. İlgili admin sonraki girişte yeni QR ile authenticator'ı yeniden kurar.
3. Audit'e `mfa.reset` (actor = super_admin) düşer.

**Doğrulama:** Yeni authenticator kodu ile giriş; eski cihaz kodları çalışmaz.

---

<a id="s3"></a>
## S3 — Hem parola hem authenticator gitti (ama başka super_admin var)

**Kim:** kilitlenen admin. **Yetki:** başka bir super_admin.

1. Başka bir super_admin panele girer → Admin yönetimi → ilgili admin.
2. **"Parola sıfırla"** (yeni davet/sıfırlama linki e-posta ile) **ve** **"MFA sıfırla"**.
3. Kilitlenen admin e-postadaki linkle yeni parola belirler + yeni QR ile authenticator kurar.
4. Audit'e `password.reset.admin` + `mfa.reset` düşer.

> Bu senaryo **neden CLI gerektirmez:** en az 2 super_admin politikası sayesinde ayakta
> olan super_admin her şeyi panelden sıfırlar.

---

<a id="s4"></a>
## S4 — 🚨 FELAKET: Tüm super_admin'ler kilitlendi (break-glass)

**Kim:** sunucuya erişimi olan operatör. **Yetki:** SYSTEM_API_KEY (break-glass CLI).

> Bu, son çaredir. En az 2 super_admin politikasına rağmen ikisi de erişimini kaybettiyse.

**Adım 0 — Yedek al (her zaman):**
```bash
docker compose exec db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/pre_breakglass.dump
docker compose cp db:/tmp/pre_breakglass.dump ./backup/pre_breakglass_$(date +%F).dump
```

**Adım 1 — Mevcut super_admin'leri listele:**
```bash
docker compose exec backend python -m app.scripts.admin_cli list-admins --role super_admin
```

**Adım 2 — Bir super_admin'in parola + MFA'sını sıfırla:**
```bash
docker compose exec backend python -m app.scripts.admin_cli reset-credentials \
    --email superadmin@firma.com --confirm
```
- Komut: geçici tek kullanımlık parola üretir (ekrana yazar) **ve** MFA'yı devre dışı bırakır
  (`totp_enabled=false`), böylece sonraki girişte yeniden kurulum QR'ı çıkar.

**Adım 3 — Giriş + yeniden kurulum:**
1. Operatör geçici parola ile giriş yapar → **hemen** kalıcı parola belirler.
2. Authenticator'ı yeni QR ile yeniden kurar → yeni yedek kodları güvene alır.

**Adım 4 — İkinci super_admin'i de kurtar** (politikayı geri sağla; S3 ile).

**Adım 5 — Denetle:** `admin_audit_log`'da break-glass kaydını (`actor_id=NULL`,
`action='breakglass.reset_credentials'`) doğrula; olayı ekip kaydına geç.

---

<a id="s5"></a>
## S5 — Bir admin ele geçirildi / işten ayrıldı (acil kilit)

**Kim:** super_admin (veya break-glass). **Öncelik:** erişimi anında kes.

1. **Oturumları iptal et:** panel → ilgili admin → **"Tüm oturumları sonlandır"**
   (o admin'in tüm aktif jti'leri Redis denylist'e; token'lar anında ölür).
   CLI karşılığı:
   ```bash
   docker compose exec backend python -m app.scripts.admin_cli revoke-sessions --email x@firma.com
   ```
2. **Devre dışı bırak:** `is_active=false` (giriş tamamen kapanır):
   ```bash
   docker compose exec backend python -m app.scripts.admin_cli disable --email x@firma.com
   ```
3. **İncele:** `admin_audit_log`'da o admin'in son işlemlerini (özellikle `table.row.*`,
   `tenant.*`) gözden geçir; gerekiyorsa geri al.
4. **Gerekirse** `SYSTEM_API_KEY` rotasyonu (şüphe varsa) — bkz. tasarım Aşama 5.

---

<a id="s6"></a>
## S6 — Hiç admin yok: ilk kurulum (bootstrap)

**Kim:** sunucuya erişimi olan operatör. **Yetki:** SYSTEM_API_KEY.

```bash
docker compose exec backend python -m app.scripts.admin_cli create-superadmin \
    --email kurucu@firma.com --full-name "Kurucu Admin"
```
1. Komut geçici parola üretir (ekrana yazar).
2. Operatör giriş → kalıcı parola + authenticator kurulumu (QR) → yedek kodlar.
3. **Politika:** hemen **ikinci** super_admin'i oluştur (panel veya CLI) — en az 2 kuralı.

---

<a id="s7"></a>
## S7 — Yedek kodlar kaybedildi (ama giriş yapılabiliyor)

1. Giriş yap (parola + authenticator).
2. Ayarlar → **"Yedek kodları yeniden üret"** (step-up ister) → eski kodların hepsi geçersiz olur.
3. Yeni kodları güvenli yere kaydet (parola yöneticisi / kasa).

---

## Ek: kurtarma sonrası kontrol listesi (her senaryodan sonra)

- [ ] Etkilenen hesapla giriş başarılı mı?
- [ ] Eski parola / eski authenticator / kullanılan tek-kullanımlık kod **geçersiz** mi?
- [ ] En az 2 aktif super_admin var mı?
- [ ] `admin_audit_log`'da ilgili kayıt(lar) göründü mü?
- [ ] Break-glass kullanıldıysa: olay ekip kaydına işlendi mi, `pg_dump` yedeği saklandı mı?
- [ ] Şüpheli erişim varsa `SYSTEM_API_KEY` rotasyonu değerlendirildi mi?

---

## Ek: sorumluluk / erişim özeti

| İşlem | read_only | support_admin | super_admin | Break-glass CLI |
|-------|:--:|:--:|:--:|:--:|
| Kendi parola sıfırlama (e-posta) | ✅ | ✅ | ✅ | — |
| Kendi MFA yeniden kurulum (yedek kodla) | ✅ | ✅ | ✅ | — |
| Başka admin parola/MFA sıfırlama | ❌ | ❌ | ✅ | ✅ |
| Admin devre dışı / oturum iptali | ❌ | ❌ | ✅ | ✅ |
| İlk super_admin oluşturma (bootstrap) | ❌ | ❌ | ❌ | ✅ |
| Tam kilitlenme kurtarma | ❌ | ❌ | ❌ | ✅ |
