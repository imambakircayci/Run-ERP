# Destek Portalı — Oturum Devir Notu

> Yeni bir sohbete geçerken bu dosya bağlamı taşır.
> Tarih: 2026-07-31 · Dal: `ofu`

---

## Nerede kaldık

Destek portalı **Aşama 0-8** tamamlandı ve yerel yığında uçtan uca doğrulandı.
Tasarım ve gerekçeler: [gelistirme-plani.md](gelistirme-plani.md) ·
Kullanım: [destek-runbook.md](destek-runbook.md)

| Aşama | Ne | Durum |
|---|---|---|
| 0 | `request_id` korelasyon omurgası | ✅ |
| 1 | `activity_log` + jenerik denetim middleware | ✅ |
| 2 | `error_log` + ön yüz hata toplama + (opsiyonel) Sentry | ✅ |
| 3 | Destek okuma API'leri | ✅ |
| 4 | Destek oturumu (impersonation) | ✅ |
| 5 | Portal ekranları + destek bandı | ✅ |
| 6 | Testler, retention script, runbook | ✅ |
| 7 | Yapısal doğrulama dökümü (hangi alan, hangi kural) | ✅ |
| 8 | Ekran/süreç bilgisi + "o ekrana bağlan" | ✅ |

**Testler:** 424 backend testi yeşil · ön yüz `tsc` temiz · canlı kontroller
26/26 (portal) + 21/21 (doğrulama dökümü) + 9/9 (ekran/süreç).

---

## Git durumu — DİKKAT

```
dal: ofu
5d2e714  feat(destek): admin destek portali …      ← push'landı
f07065c  fix(e-fatura,malzeme): …                  ← push'landı
```

**Aşama 8 ve bcrypt düzeltmesi sonrası değişiklikler COMMIT'LENMEDİ:**
23 değişik + 3 yeni dosya. Başlıcaları:

- `app/core/screen_catalog.py` *(yeni)* — ekran yolu → süreç/ekran adı
- `app/core/security.py` — bcrypt 72 bayt sınırı
- `alembic/versions/20260729_01_screen_path.py` *(yeni)*
- `tests/test_screen_catalog.py`, `tests/test_password_length_limit.py` *(yeni)*
- `features/support/*`, `admin/(panel)/support/*` — sütunlar + bağlanma akışı
- `features/admin/{components/StepUpModal,services/stepUp,store/adminStore}` — step-up
  metni artık işleme göre değişiyor

---

## Canlı testte bulunan ve düzeltilen gerçek bug'lar

1. **bcrypt 72 BAYT sınırı** — `MAX_PASSWORD_LENGTH` 128 *karakter* kabul ediyordu.
   Türkçe harfler UTF-8'de 2 bayt: 45 karakterlik parola 87 bayt → giriş uçlarında
   **500**. Kimlik doğrulaması gerektirmeyen uçlar, yani herkes tetikleyebiliyordu.
   → 401 (giriş) / 400 + anlaşılır mesaj (kayıt).
2. **Büyük 422 yanıtlarında döküm tamamen kayboluyordu** — gövde boyut sınırını aşıp
   kesiliyordu. Döküm artık handler'dan `request.state` ile geliyor.
3. **`route_template` yanlıştı** — iç router'a göreli (`/login`), parametresiz uçlarda
   boş. Artık gerçek yoldan üretiliyor.
4. **`missing` kuralında `input` = tüm üst nesne** — anlamsız + kayıt şişmesi.
5. **Step-up modalı "Yedekleme/Geri Yükleme" diye sabitti.**
6. **Ekran yolunda query düşüyordu** — `?id=…` olmadan destek boş ekrana gidiyordu.

---

## Operasyon tuzağı

Backend/frontend konteynerleri yeniden oluşturulduğunda IP'leri değişir; nginx
upstream'i açılışta bir kez çözdüğü için **502** verir:

```bash
docker compose restart nginx
```

Kalıcı çözüm nginx'e dinamik DNS çözümü eklemek — **yapılmadı**.

---

## Yerel ortam

```bash
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d
```

- Uygulama: `http://localhost:8080` · DB: `127.0.0.1:5433` (`erp_admin` / `kobi_erp`)
- `docker-compose.local.yml` gitignore'da; portları YALNIZ loopback'e bağlar
- Migration head: `20260729_01`
- Test tenant: **E2E Destek Testi** (`e2e-destek@example.com` / `E2eDestek!2026`)
- Test admin hesapları (`e2e-admin@`, `ui-test@`, `ui2@`, `ui3@`) devre dışı bırakıldı

---

## Açık konular

1. **İsteği yeniden oynatma (replay)** — kullanıcı "hata alınan ekranı submit etmiyor"
   dedi. Ekran artık doğru parametrelerle açılıyor; isteğin *yeniden gönderilmesi*
   bilerek yapılmadı (mükerrer fatura/stok riski). Güvenli öneri: gövdeyi forma önden
   doldurmak, submit'e destek personeli bassın. **Kullanıcı onayı bekliyor.**
2. **Ön yüz Sentry** (`@sentry/nextjs`) — self-hosted mı bulut mu kararına bağlı.
3. **Saklama süreleri** 365/180 gün varsayılan; teyit edilmedi.
4. **`E2E Destek Testi` tenant'ı** duruyor — silmek şema düşürmek demek, kullanıcıya
   bırakıldı.
5. **nginx dinamik DNS** — yukarıdaki 502 tuzağı için kalıcı çözüm.
