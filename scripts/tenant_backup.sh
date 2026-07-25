#!/usr/bin/env bash
# Run-ERP Tenant Yedekleme Betiği
# Bu script pg_dump ile sadece belirli bir tenant şemasını yedekler.

set -e

if [ -z "$1" ]; then
    echo "Kullanım: $0 <tenant_schema>"
    exit 1
fi

TENANT_SCHEMA=$1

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

if ! restic snapshots &> /dev/null; then
    restic init
fi

TMP_BACKUP_DIR="/tmp/runerp_tenant_backup_${TENANT_SCHEMA}_$(date +%s)"
mkdir -p "$TMP_BACKUP_DIR"

echo "Tenant şeması yedekleniyor: $TENANT_SCHEMA ..."
docker compose exec -T db pg_dump -U erp_admin -d kobi_erp -n "$TENANT_SCHEMA" -Fc > "$TMP_BACKUP_DIR/tenant_${TENANT_SCHEMA}.dump"

echo "Restic ile R2'ye yükleniyor..."
restic backup "$TMP_BACKUP_DIR" --tag "tenant-backup" --tag "tenant:${TENANT_SCHEMA}"

rm -rf "$TMP_BACKUP_DIR"

echo "Yedekleme İşlemi Başarıyla Tamamlandı!"
