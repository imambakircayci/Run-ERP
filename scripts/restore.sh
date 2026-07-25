#!/usr/bin/env bash
# Run-ERP Geri Yükleme Betiği
# Kullanım: 
#   ./scripts/restore.sh list             -> Mevcut yedekleri listeler
#   ./scripts/restore.sh fetch <SNAPSHOT> -> Yedeği bilgisayara (restore-out klasörüne) indirir
#   ./scripts/restore.sh db <SNAPSHOT>    -> İndirilen yedeği doğrudan canlı veritabanına uygular (TEHLİKELİ)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" &> /dev/null && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_DIR"

if [ ! -f ".backup.env" ]; then
    echo "HATA: .backup.env dosyası bulunamadı."
    exit 1
fi
set -a
source .backup.env
set +a

COMMAND=$1
SNAPSHOT=$2

if [ "$COMMAND" == "list" ]; then
    restic snapshots
    exit 0
fi

if [ -z "$SNAPSHOT" ]; then
    echo "HATA: Lütfen bir snapshot ID belirtin (veya 'latest' yazın)."
    echo "Örnek: ./scripts/restore.sh fetch latest"
    exit 1
fi

RESTORE_DIR="$PROJECT_DIR/restore-out"

if [ "$COMMAND" == "fetch" ]; then
    echo "Yedek $SNAPSHOT R2'den indiriliyor..."
    rm -rf "$RESTORE_DIR"
    mkdir -p "$RESTORE_DIR"
    
    restic restore "$SNAPSHOT" --target "$RESTORE_DIR"
    
    # Restic dosyaları indirdiğinde, orijinal path ağacını da oluşturur
    # Örneğin: restore-out/tmp/runerp_backup_tmp_123123/db.dump
    # Dosyaları düzeltip köke taşıyalım
    ACTUAL_BACKUP_DIR=$(find "$RESTORE_DIR/tmp" -name "runerp_backup_tmp_*" | head -n 1)
    
    if [ -n "$ACTUAL_BACKUP_DIR" ]; then
        mv "$ACTUAL_BACKUP_DIR"/* "$RESTORE_DIR/"
        rm -rf "$RESTORE_DIR/tmp"
        echo "Yedek başarıyla $RESTORE_DIR dizinine çıkartıldı."
        ls -la "$RESTORE_DIR"
    else
        echo "UYARI: İndirilen yedeğin klasör yapısı beklenenden farklı."
    fi
    exit 0
fi

if [ "$COMMAND" == "db" ]; then
    read -p "DİKKAT: Bu işlem CANLI veritabanının üzerine yazar. Devam etmek istiyor musunuz? (evet/hayir): " onay
    if [ "$onay" != "evet" ]; then
        echo "İşlem iptal edildi."
        exit 0
    fi
    
    if [ ! -f "$RESTORE_DIR/db.dump" ]; then
        echo "HATA: db.dump bulunamadı. Önce fetch ile indirin:"
        echo "./scripts/restore.sh fetch $SNAPSHOT"
        exit 1
    fi
    
    echo "Veritabanı geri yükleniyor (pg_restore)..."
    
    # Veritabanına dump'ı bas (Postgres containerına dosyayı aktarıp pg_restore yapıyoruz)
    cat "$RESTORE_DIR/db.dump" | docker-compose exec -T db pg_restore -U erp_admin -d kobi_erp --clean --if-exists
    
    echo "Veritabanı başarıyla geri yüklendi!"
    exit 0
fi

echo "HATA: Geçersiz komut. 'list', 'fetch' veya 'db' kullanın."
exit 1
