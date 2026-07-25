#!/usr/bin/env bash
# Run-ERP Tenant Geri Yükleme Betiği
# Sadece belirli bir tenant şemasını belirtilen Restic snapshot'ından geri yükler.

set -e

if [ -z "$2" ]; then
    echo "Kullanım: $0 <tenant_schema> <snapshot_id>"
    exit 1
fi

TENANT_SCHEMA=$1
SNAPSHOT_ID=$2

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

TMP_RESTORE_DIR="/tmp/runerp_tenant_restore_${TENANT_SCHEMA}_$(date +%s)"
mkdir -p "$TMP_RESTORE_DIR"

echo "Restic'ten $SNAPSHOT_ID id'li snapshot içindeki $TENANT_SCHEMA verisi indiriliyor..."
restic dump "$SNAPSHOT_ID" /tmp/runerp_tenant_backup_${TENANT_SCHEMA}*/tenant_${TENANT_SCHEMA}.dump > "$TMP_RESTORE_DIR/tenant_${TENANT_SCHEMA}.dump"

echo "Mevcut $TENANT_SCHEMA şeması temizleniyor ve veritabanına geri yükleniyor..."
docker compose exec -T db psql -U erp_admin -d kobi_erp -c "DROP SCHEMA IF EXISTS \"$TENANT_SCHEMA\" CASCADE;"

docker compose exec -T db pg_restore -U erp_admin -d kobi_erp -1 -n "$TENANT_SCHEMA" < "$TMP_RESTORE_DIR/tenant_${TENANT_SCHEMA}.dump"

rm -rf "$TMP_RESTORE_DIR"

echo "Geri Yükleme İşlemi Başarıyla Tamamlandı!"
