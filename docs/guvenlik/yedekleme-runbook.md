# Yedekleme & Geri Yükleme Runbook

Run-ERP için günlük + periyodik yedekleme. Yedekler **şifreli** olarak **Cloudflare R2**'ye
gider (10 GB süresiz ücretsiz, çıkış/restore ücreti yok). Araç: **restic**
(şifreli + artımlı + dedup + otomatik saklama).

> Bu doküman güvenlik denetimindeki açık maddeyi kapatır:
> _"Yedekleme + geri yükleme provası (PostgreSQL) ve şifreli yedek."_ — bkz. `guvenlik-denetimi.md`.

## Ne yedekleniyor?

| Veri | Kaynak | Yöntem |
|------|--------|--------|
| Tüm veritabanı (tüm `tenant_*` şemaları) | `db` servisi | `pg_dump -Fc` |
| Yüklenen dosyalar | `runerp_material_uploads` volume | `tar.gz` |
| Backend sırları | `ERP-Backend/.env` | dosya kopyası (restic şifreler) |
| Redis (cache/oturum) | — | **yedeklenmez**, yeniden üretilir |

Dosyalar:
- `scripts/backup.sh` — yedek alır ve R2'ye yükler (cron çağırır)
- `scripts/restore.sh` — R2'den indirir / geri yükler
- `scripts/backup.env.example` — sır şablonu (sunucuda `.backup.env` olarak doldurulur)

---

## Kurulum (sunucuda, tek seferlik)

Sunucu: `root@<SERVER_IP>`, proje `/root/Run-ERP`.

### 1. Cloudflare R2 hesabı ve bucket

1. Cloudflare hesabı aç (ücretsiz) → sol menü **R2**. (Kredi kartı istenir; ücretsiz kotada ücret çıkmaz.)
2. **Create bucket** → ad: `run-erp-backup` (bölge: otomatik).
3. **R2 > Overview** sayfasından **Account ID**'yi not al.
4. **Manage R2 API Tokens > Create API Token**:
   - İzin: **Object Read & Write**
   - Yalnızca `run-erp-backup` bucket'ına kısıtla
   - Oluşan **Access Key ID** ve **Secret Access Key**'i kaydet (Secret bir daha gösterilmez).

### 2. restic kurulumu

```bash
apt-get update && apt-get install -y restic
restic version   # 0.16+ olmalı
```

### 3. Sır dosyası

```bash
cd /root/Run-ERP
cp scripts/backup.env.example .backup.env
chmod 600 .backup.env
nano .backup.env
```

Doldurulacaklar:
- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` → R2 API token değerleri
- `RESTIC_REPOSITORY` → `s3:https://<ACCOUNT_ID>.r2.cloudflarestorage.com/run-erp-backup`
- `RESTIC_PASSWORD` → güçlü parola: `openssl rand -base64 32`

> ⚠️ `RESTIC_PASSWORD`'ü **ayrıca** güvenli bir yerde (parola yöneticisi) sakla.
> Bu parola kaybolursa **yedekler kalıcı olarak açılamaz** — restic'te kurtarma yolu yoktur.

### 4. İlk yedek (deponun başlatılması dahil)

```bash
cd /root/Run-ERP
bash scripts/backup.sh
```

İlk çalıştırmada script `restic init` ile depoyu oluşturur, sonra ilk anlık görüntüyü alır.
Sonda `restic snapshots` çıktısını görmelisin.

---

## Zamanlama (cron)

Günlük 03:00 yedek + haftalık (Pazar) çıktının log'a düşmesi. `crontab -e`:

```cron
# Run-ERP — günlük yedek (her gece 03:00), çıktı log dosyasına
0 3 * * *  cd /root/Run-ERP && /usr/bin/bash scripts/backup.sh >> /var/log/run-erp-backup.log 2>&1
```

Saklama politikası zaten her çalıştırmada `scripts/backup.sh` içinde uygulanır
(varsayılan: **7 günlük + 4 haftalık + 6 aylık** tutulur, gerisi silinir → ~3-4 ay geri dönüş).
Değiştirmek için `.backup.env` içindeki `KEEP_DAILY/KEEP_WEEKLY/KEEP_MONTHLY`.

Log kontrolü:
```bash
tail -n 40 /var/log/run-erp-backup.log
```

Opsiyonel — başarısızlıkta uyarı: cron satırının sonuna basit bir kontrol ekleyip
başarısızsa e-posta/webhook tetikleyebilirsin (demo aşamasında log takibi yeterli).

---

## Geri yükleme provası (kurulumdan sonra MUTLAKA bir kez yap)

> Test edilmemiş yedek, yedek değildir. Bu provayı ilk kurulumda çalıştır.

### A. Sadece indir (üretime dokunmaz)

```bash
cd /root/Run-ERP
bash scripts/restore.sh list          # anlık görüntüler
bash scripts/restore.sh fetch latest  # en son yedeği ./restore-out içine indirir
```

`restore-out/` içinde `db.dump`, `uploads.tar.gz`, `backend.env.bak` görmelisin.
Bu, yedeğin okunabilir/çözülebilir olduğunu kanıtlar.

### B. Veritabanına geri yükleme (ÜZERİNE YAZAR — dikkat)

```bash
bash scripts/restore.sh db latest
```

Script onay ister (`evet`), sonra `pg_restore --clean --if-exists` ile geri yükler ve
`tenant_*` şema listesini gösterir. Doğrulama: şema sayısı ve birkaç tenant'ta kayıt kontrolü.

> Gerçek provayı üretim yerine boş/test bir DB'de yapmak istersen: geçici bir postgres
> konteyneri kaldırıp `RESTORE_OUT` içindeki `db.dump`'ı ona `pg_restore` et.

### C. Yüklenen dosyaların geri yüklenmesi

```bash
# restore-out/.../uploads.tar.gz yolunu bul, sonra volume'e aç:
docker run --rm -v runerp_material_uploads:/data -v "$PWD/restore-out":/backup alpine \
  sh -c 'cd /data && tar xzf /backup/<...>/uploads.tar.gz'
```

---

## Sık işlemler

| İş | Komut |
|----|-------|
| Anlık görüntüleri gör | `bash scripts/restore.sh list` |
| Elle yedek al | `bash scripts/backup.sh` |
| Depo bütünlüğü | `source .backup.env && restic check` |
| Depo boyutu / istatistik | `source .backup.env && restic stats` |
| Belirli tarihe dön | `bash scripts/restore.sh db <SNAPSHOT_ID>` |

## Notlar & sınırlar

- **Şifreleme:** Tüm veri R2'ye restic ile AES-256 şifreli gider; R2'de düz metin veri durmaz.
- **Maliyet:** R2 10 GB ücretsiz kotası + restic (açık kaynak) → 0 ₺. `pg_dump` sıkıştırılmış
  olduğu için demo verisiyle kotanın çok altında kalır.
- **İkinci konum (opsiyonel, 3-2-1):** Sunucu tümden kaybolursa diye R2 bucket'ının
  ikinci bir ücretsiz konuma (ör. OneDrive) `rclone` ile kopyalanması ayrıca kurulabilir.
- **Redis** kasıtlı olarak yedeklenmez (cache/oturum, yeniden üretilir).
- **PostgreSQL ana sürüm yükseltmesinde** (15→18 vb.) `pg_dump/pg_restore` yolu volume
  kopyasına göre güvenlidir — bu yüzden ham volume değil `pg_dump` kullanılıyor.
