#!/usr/bin/env bash
# Run-ERP Yedekleme Betiği
# Bu script pg_dump ile veritabanını, docker volume'u ve backend .env dosyasını
# restic kullanarak Cloudflare R2'ye şifreli olarak yedekler.

set -e

# Projenin kök dizinine geç (script her zaman projeden çalıştırılır varsayımıyla)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" &> /dev/null && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_DIR"

if [ ! -f ".backup.env" ]; then
    echo "HATA: .backup.env dosyası bulunamadı. Lütfen scripts/backup.env.example dosyasını .backup.env olarak kopyalayıp doldurun."
    exit 1
fi

set -a
source .backup.env
set +a

# Değişkenleri kontrol et
if [ -z "$RESTIC_PASSWORD" ] || [ -z "$RESTIC_REPOSITORY" ] || [ -z "$AWS_ACCESS_KEY_ID" ] || [ -z "$AWS_SECRET_ACCESS_KEY" ]; then
    echo "HATA: .backup.env içindeki gerekli Restic/R2 değişkenleri eksik."
    exit 1
fi

echo "========================================="
echo "Başlıyor: Run-ERP Yedekleme ($(date))"
echo "========================================="

# 1. Restic deposu (repository) oluşturulmamışsa oluştur
if ! restic snapshots &> /dev/null; then
    echo "Restic deposu başlatılmamış. İlk kurulum yapılıyor (init)..."
    restic init
    echo "Restic deposu başarıyla oluşturuldu."
fi

# Geçici yedek dizini (Yedekler restic'e gönderildikten sonra silinecek)
TMP_BACKUP_DIR="/tmp/runerp_backup_tmp_$(date +%s)"
mkdir -p "$TMP_BACKUP_DIR"

echo "[1/3] Veritabanı yedeği alınıyor (pg_dump -Fc)..."
docker-compose exec -T db pg_dump -U erp_admin -d kobi_erp -Fc > "$TMP_BACKUP_DIR/db.dump"

echo "[2/3] Backend ortam değişkenleri kopyalanıyor..."
cp "$PROJECT_DIR/ERP-Backend/.env" "$TMP_BACKUP_DIR/backend.env.bak"

echo "[3/3] Docker volume (uploads) arşivleniyor..."
# Volume'u okumak için geçici bir alpine container çalıştırıyoruz
docker run --rm -v runerp_material_uploads:/data -v "$TMP_BACKUP_DIR":/backup alpine \
  sh -c 'cd /data && tar czf /backup/uploads.tar.gz .'

echo "Tüm dosyalar toplandı. Restic ile R2'ye şifreli yükleme başlatılıyor..."

# Restic Backup Komutu
restic backup "$TMP_BACKUP_DIR" --tag "automated-backup"

# Temizlik: Geçici dosyaları sil
rm -rf "$TMP_BACKUP_DIR"

echo "Yükleme tamamlandı. Eski yedekler (retention policy) temizleniyor..."

# Retention Policy (Politikaya uymayan eski yedekleri sil)
KEEP_DAILY=${KEEP_DAILY:-7}
KEEP_WEEKLY=${KEEP_WEEKLY:-4}
KEEP_MONTHLY=${KEEP_MONTHLY:-6}

restic forget --keep-daily "$KEEP_DAILY" --keep-weekly "$KEEP_WEEKLY" --keep-monthly "$KEEP_MONTHLY" --prune

echo "========================================="
echo "Yedekleme İşlemi Başarıyla Tamamlandı! ($(date))"
echo "Güncel Snapshots:"
restic snapshots
echo "========================================="
