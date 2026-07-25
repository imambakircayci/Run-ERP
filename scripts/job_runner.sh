#!/usr/bin/env bash
# Run-ERP System Job Runner
# Bu script cron ile her dakika çalıştırılır, bekleyen backup/restore işlerini okur ve çalıştırır.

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

# Bekleyen işleri bul
# JSON olarak formatla, id ve job_type, target_tenant_schema al
JOBS=$(docker compose exec -T db psql -U erp_admin -d kobi_erp -t -c "
    SELECT json_build_object(
        'id', id,
        'job_type', job_type,
        'target_tenant_schema', target_tenant_schema,
        'target_snapshot_id', target_snapshot_id
    ) FROM system_jobs WHERE status = 'pending' ORDER BY created_at ASC LIMIT 1;
")

if [ -z "$(echo "$JOBS" | xargs)" ]; then
    # Bekleyen iş yok
    exit 0
fi

JOB_JSON=$(echo "$JOBS" | xargs)
JOB_ID=$(echo "$JOB_JSON" | grep -o '"id": *"[^"]*"' | cut -d '"' -f 4)
JOB_TYPE=$(echo "$JOB_JSON" | grep -o '"job_type": *"[^"]*"' | cut -d '"' -f 4)
TARGET_TENANT=$(echo "$JOB_JSON" | grep -o '"target_tenant_schema": *"[^"]*"' | cut -d '"' -f 4)
TARGET_SNAPSHOT=$(echo "$JOB_JSON" | grep -o '"target_snapshot_id": *"[^"]*"' | cut -d '"' -f 4)

echo "İşleniyor: $JOB_ID ($JOB_TYPE)"

# İşleniyora al
docker compose exec -T db psql -U erp_admin -d kobi_erp -c "UPDATE system_jobs SET status = 'processing', started_at = NOW() WHERE id = '$JOB_ID';"

LOG_FILE="/tmp/job_${JOB_ID}.log"

run_job() {
    if [ "$JOB_TYPE" = "backup_tenant" ]; then
        "$SCRIPT_DIR/tenant_backup.sh" "$TARGET_TENANT"
    elif [ "$JOB_TYPE" = "restore_tenant" ]; then
        "$SCRIPT_DIR/tenant_restore.sh" "$TARGET_TENANT" "$TARGET_SNAPSHOT"
    elif [ "$JOB_TYPE" = "backup_full" ]; then
        "$SCRIPT_DIR/backup.sh"
    elif [ "$JOB_TYPE" = "restore_full" ]; then
        "$SCRIPT_DIR/restore.sh" full "$TARGET_SNAPSHOT"
    else
        echo "Bilinmeyen iş türü: $JOB_TYPE"
        return 1
    fi
}

set +e
run_job > "$LOG_FILE" 2>&1
STATUS=$?
set -e

# Logları DB'ye kaydetmek için içeriği al (tek tırnakları kaçır)
LOG_CONTENT=$(cat "$LOG_FILE" | sed "s/'/''/g")

if [ $STATUS -eq 0 ]; then
    docker compose exec -T db psql -U erp_admin -d kobi_erp -c "UPDATE system_jobs SET status = 'completed', completed_at = NOW(), logs = '$LOG_CONTENT' WHERE id = '$JOB_ID';"
    echo "İşlem başarıyla tamamlandı."
else
    docker compose exec -T db psql -U erp_admin -d kobi_erp -c "UPDATE system_jobs SET status = 'failed', completed_at = NOW(), logs = '$LOG_CONTENT' WHERE id = '$JOB_ID';"
    echo "İşlem başarısız oldu."
fi

rm -f "$LOG_FILE"
