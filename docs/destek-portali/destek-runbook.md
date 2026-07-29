# Destek Portalı — Çalışma Kılavuzu (Runbook)

> Destek personeli ve platform yöneticileri için günlük kullanım rehberi.
> Tasarım gerekçeleri: [gelistirme-plani.md](gelistirme-plani.md)

---

## 1. Kim neyi görebilir

| Rol | Aktivite/hata görüntüleme | Destek oturumu açma | Denetim izi |
|-----|:---:|:---:|:---:|
| `super_admin` | ✅ | ✅ | ✅ |
| `support_admin` | ✅ | ✅ | ✅ |
| `read_only` | ❌ | ❌ | ❌ |

Destek oturumu açmak **step-up** ister: son 5 dakika içinde authenticator kodunuzu
yeniden girmiş olmanız gerekir. Panel bunu otomatik sorar.

Ham `SYSTEM_API_KEY` (break-glass) ile destek oturumu **açılamaz** — denetim izi
"kim bağlandı" sorusunu cevaplayamayacağı için reddedilir. **Sonlandırma bunun
dışındadır:** aktif bir oturumu kesmek her koşulda mümkün olmalı, o yüzden

```bash
curl -X DELETE -H "X-System-API-Key: $SYSTEM_API_KEY" http://SUNUCU/api/v1/admin/support/sessions/<id>
```

acil durumda çalışır; denetim kaydında aktör `break-glass` görünür.

---

## 2. Tipik destek akışı

### 2.1 Kullanıcı "hata aldım" diyor

1. Kullanıcıdan ekrandaki **destek kodunu** isteyin (`Destek kodu: a1b2c3…`).
   Sunucu hatalarında mesajın sonunda görünür; ayrıca her yanıtın `X-Request-Id`
   başlığında bulunur.
2. **Destek Konsolu → Destek kodu** alanına yazıp arayın.
3. Açılan aktivite kaydında: hangi uç çağrıldı, hangi gövdeyle, hangi hata döndü.
4. Aynı koda ait hata kaydına geçip **stack trace**'i inceleyin.

### 2.2 Kullanıcı destek kodunu vermiyor / hatırlamıyor

1. **Destek Konsolu**'nda şirketi seçin.
2. "Son başarısız istekler" listesinden kullanıcı ve saate göre bulun.
3. Ya da **Aktivite Kayıtları** ekranında kullanıcı + tarih filtreleyin.

### 2.3 "Aynı hata birçok müşteride" şüphesi

**Destek Konsolu → Sık tekrarlayan hatalar**: parmak izine göre gruplanır.
`Şirket` sütunu kaç farklı müşterinin etkilendiğini gösterir → sistemik hata işareti.

---

## 3. Kullanıcı olarak bağlanma (destek oturumu)

### 3.1 Nasıl

1. **Destek Konsolu**'nda şirketi seçin → **Kullanıcı olarak bağlan**.
2. Kullanıcıyı seçin ve **sebep** yazın (en az 10 karakter, zorunlu).
3. Authenticator kodunuzu girin (step-up).
4. Yeni sekmede müşterinin arayüzü açılır; üstte kırmızı **destek oturumu bandı** olur.

### 3.2 Kurallar

- Oturum **30 dakika** sürer, **yenilenmez**. Süre dolarsa yeni sebep + yeni step-up.
- Oturum içinde yaptığınız **her işlem** adınıza kaydedilir (`activity_log.impersonator_email`).
- Müşteri, oturumu ve gerekçesini kendi panelinden görebilir.
- İşiniz bittiğinde **Destek Oturumları → Sonlandır** deyin; süreyi beklemeyin.

### 3.3 Yapamayacağınız işlemler

Destek oturumunda şu uçlar **403** döner (`SUPPORT_ACTION_FORBIDDEN`):

- parola değiştirme,
- e-posta değiştirme / doğrulama,
- tüm oturumları kapatma,
- token yenileme, parola sıfırlama.

Bunlar yetki kısıtı değil, **hesap devralma** koruması. Kullanıcının parolasının
değişmesi gerekiyorsa kullanıcının kendisi yapmalı ya da şirket yöneticisi
tenant panelinden sıfırlamalı.

### 3.4 Dikkat — tam yetki

Karar gereği destek oturumunda **iş işlemlerinde tam yetkiniz vardır**: fatura kesebilir,
stok hareketi yaratabilir, kayıt silebilirsiniz. Bunlar gerçek müşteri verisidir ve
çoğu geri alınamaz. Değişiklik yapmadan önce müşteriye teyit ettirin.

---

## 4. Veri, gizlilik ve saklama

| Tablo | Ne tutar | Saklama |
|-------|----------|---------|
| `public.activity_log` | Her yazma isteği + hataya düşen okumalar, maskeli gövde | 365 gün |
| `public.error_log` | Sunucu + ön yüz hataları, stack trace | 180 gün |
| `public.support_sessions` | Destek oturumları | 365 gün |
| `public.admin_audit_log` | Admin yönetim işlemleri | süresiz |

- Gövdelerde parola, token, API anahtarı, IBAN, kart alanları **`***`** olarak yazılır
  (`app/core/masking.py`). Giriş (login) uçlarının gövdesi hiç saklanmaz.
- Bu tablolar kişisel veri içerir; KVKK envanterine dahil edilmelidir.

### 4.1 Temizlik (retention)

```bash
docker compose exec backend python -m app.scripts.prune_support_logs --dry-run
```

`--dry-run` kaç satırın etkileneceğini gösterir; onaylayınca bayraksız çalıştırın.
Günde bir kez, düşük trafikli saatte cron ile çalıştırılması önerilir.

---

## 5. Yapılandırma

| Ayar | Varsayılan | Ne işe yarar |
|------|-----------|--------------|
| `ACTIVITY_AUDIT_ENABLED` | `true` | Aktivite denetimi kill-switch |
| `ACTIVITY_AUDIT_BODY_MAX_BYTES` | `8192` | Kaydedilen azami gövde boyutu |
| `ACTIVITY_AUDIT_RETENTION_DAYS` | `365` | Aktivite saklama süresi |
| `ERROR_LOG_RETENTION_DAYS` | `180` | Hata kaydı saklama süresi |
| `SUPPORT_SESSION_EXPIRE_MINUTES` | `30` | Destek oturumu ömrü |
| `CLIENT_ERROR_RATE_LIMIT_PER_MINUTE` | `20` | Ön yüz hata bildirim kotası |
| `SENTRY_DSN` | boş | Boşken Sentry hiç kurulmaz, veri dışarı çıkmaz |

---

## 6. Sorun giderme

**Aktivite kaydı hiç gelmiyor**
`ACTIVITY_AUDIT_ENABLED` kapalı olabilir. Ayrıca middleware yazma hatalarını
**yutar** (istek düşmesin diye) — backend log'unda `activity_log yazılamadı` arayın.

**Hata kaydında istek gövdesi boş**
Gövdeyi yakalayan aktivite middleware'idir. `ACTIVITY_AUDIT_ENABLED=false` iken
hata kayıtları gövdesiz kalır. Ayrıca JSON olmayan (dosya yükleme) gövdeler saklanmaz.

**Destek oturumu 401 veriyor**
Oturum sonlandırılmış veya süresi dolmuş olabilir; ayrıca kullanıcının parolası
değiştiyse (`token_version` arttıysa) token geçersizleşir. Yeni oturum açın.

**Destek oturumu açılırken 403 `STEP_UP_REQUIRED`**
Step-up penceresi (5 dk) dolmuş. Panel authenticator kodunu tekrar soracaktır.

**Panelde "Bu işlem için yetkiniz yok"**
Rolünüz `read_only` olabilir. Destek verilerine erişim `support_admin` veya
`super_admin` ister.
