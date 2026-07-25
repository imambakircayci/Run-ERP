"""Admin yedekleme/geri yükleme iş emirleri uçları.

Listeleme → PERM_ADMIN_VIEW (salt okunur).
Oluşturma → PERM_ADMIN_MANAGE (super_admin + step-up).
"""

import json
import subprocess
import uuid
import datetime
import os
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin_permission
from app.core.auth import rbac
from app.core.auth.principal import Principal
from app.core.config import get_settings
from app.db.session import get_db_session, AsyncSessionFactory
from app.models.system_job import JobStatus, JobType, SystemJob
from app.repositories.system_job_repository import SystemJobRepository
from app.schemas.system_job import SystemJobCreate, SystemJobResponse, ResticSnapshotResponse

router = APIRouter()


@router.post("", response_model=SystemJobResponse)
async def create_backup_job(
    job_in: SystemJobCreate,
    background_tasks: BackgroundTasks,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
    session: AsyncSession = Depends(get_db_session),
) -> Any:
    """Sistem yedeği veya tenant yedeği almak / geri yüklemek için yeni bir iş emri oluşturur."""

    repo = SystemJobRepository(session)

    # İş kuralları
    if job_in.job_type in (JobType.BACKUP_TENANT, JobType.RESTORE_TENANT):
        if not job_in.target_tenant_schema:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tenant backup/restore requires target_tenant_schema",
            )

    if job_in.job_type in (JobType.RESTORE_FULL, JobType.RESTORE_TENANT):
        if not job_in.target_snapshot_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Restore jobs require target_snapshot_id",
            )

    actor_id = uuid.UUID(principal.id) if principal else None

    job = SystemJob(
        job_type=job_in.job_type,
        target_tenant_schema=job_in.target_tenant_schema,
        target_snapshot_id=job_in.target_snapshot_id,
        status=JobStatus.PENDING,
        created_by=actor_id,
    )

    job = await repo.create(job)
    
    # Arka planda yedekleme işlemini başlat
    if job.job_type in (JobType.BACKUP_FULL, JobType.BACKUP_TENANT):
        background_tasks.add_task(execute_backup, job.id, job.job_type, job.target_tenant_schema)
        
    return job

async def execute_backup(job_id: uuid.UUID, job_type: JobType, tenant_schema: str | None):
    logs = "Başlatılıyor...\n"
    status_val = JobStatus.PROCESSING
    
    async with AsyncSessionFactory() as session:
        await session.execute(update(SystemJob).where(SystemJob.id == job_id).values(status=status_val, started_at=datetime.datetime.utcnow()))
        await session.commit()
        
    try:
        # Kimlik bilgileri merkezi ayarlardan (env) gelir — koda ASLA gömülmez.
        settings = get_settings()
        db_user = settings.POSTGRES_USER
        db_pass = settings.POSTGRES_PASSWORD
        db_name = settings.POSTGRES_DB
        db_host = settings.POSTGRES_HOST
        db_port = str(settings.POSTGRES_PORT)
        
        env = os.environ.copy()
        env["PGPASSWORD"] = db_pass
        
        backup_file = f"/tmp/backup_{job_id}.sql"
        
        if job_type == JobType.BACKUP_TENANT and tenant_schema:
            cmd = ["pg_dump", "-h", db_host, "-p", db_port, "-U", db_user, "-n", tenant_schema, "-F", "c", "-f", backup_file, db_name]
            tags = [f"tenant:{tenant_schema}", "tenant-backup"]
        else:
            cmd = ["pg_dump", "-h", db_host, "-p", db_port, "-U", db_user, "-F", "c", "-f", backup_file, db_name]
            tags = ["full-backup"]
            
        logs += f"Veritabanı yedeği alınıyor (pg_dump)...\n"
        dump_result = subprocess.run(cmd, env=env, check=True, capture_output=True, text=True)
        logs += dump_result.stderr + "\nVeritabanı yedeği başarılı.\n"
        
        restic_cmd = ["restic", "backup", backup_file]
        for tag in tags:
            restic_cmd.extend(["--tag", tag])
            
        logs += f"Cloudflare R2'ye yükleniyor (restic)...\n"
        restic_result = subprocess.run(restic_cmd, check=True, capture_output=True, text=True)
        logs += restic_result.stdout + "\n" + restic_result.stderr + "\nCloudflare R2 yüklemesi başarılı."
        
        status_val = JobStatus.COMPLETED
    except subprocess.CalledProcessError as e:
        logs += f"\nHata oluştu! Çıkış Kodu: {e.returncode}\nÇıktı:\n{e.stdout}\nHata Detayı:\n{e.stderr}"
        status_val = JobStatus.FAILED
    except Exception as e:
        logs += f"\nBeklenmeyen Hata: {str(e)}"
        status_val = JobStatus.FAILED
    finally:
        if 'backup_file' in locals() and os.path.exists(backup_file):
            os.remove(backup_file)
            
        async with AsyncSessionFactory() as session:
            await session.execute(update(SystemJob).where(SystemJob.id == job_id).values(status=status_val, logs=logs, completed_at=datetime.datetime.utcnow()))
            await session.commit()


@router.get("/snapshots", response_model=list[ResticSnapshotResponse])
async def get_snapshots(
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_VIEW)),
) -> Any:
    """
    Cloudflare R2'den doğrudan Restic snapshot'larını çeker.
    Yedeklerin canlı listesini döner.
    """
    try:
        # Backend container'ında yüklü olan restic'i kullanarak snapshot'ları al.
        # Çevre değişkenleri (.backup.env) docker-compose üzerinden geliyor.
        result = subprocess.run(
            ["restic", "snapshots", "--json", "--no-lock"],
            capture_output=True,
            text=True,
            check=True,
            timeout=10
        )
        snapshots = json.loads(result.stdout)
        
        # En yeni yedekler en üstte görünsün diye tersine çeviriyoruz
        snapshots.reverse()
        
        return [
            ResticSnapshotResponse(
                id=s.get("id", ""),
                time=s.get("time", ""),
                tree=s.get("tree", ""),
                paths=s.get("paths", []),
                hostname=s.get("hostname", ""),
                username=s.get("username", ""),
                tags=s.get("tags", [])
            )
            for s in snapshots
        ]
    except subprocess.CalledProcessError as e:
        if "unable to open config file" in e.stderr:
            return []
            
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Restic çağrısı başarısız oldu: {e.stderr}"
        )
    except json.JSONDecodeError:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Restic çıktısı çözümlenemedi."
        )
    except FileNotFoundError:
         raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Restic yüklü değil veya bulunamadı."
        )

@router.get("", response_model=list[SystemJobResponse])
async def list_backup_jobs(
    skip: int = 0,
    limit: int = 100,
    _p: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_VIEW)),
    session: AsyncSession = Depends(get_db_session),
) -> Any:
    """Tüm backup/restore iş emirlerini listeler."""
    repo = SystemJobRepository(session)
    jobs = await repo.get_all(skip=skip, limit=limit)
    return jobs


@router.get("/{job_id}", response_model=SystemJobResponse)
async def get_backup_job(
    job_id: uuid.UUID,
    _p: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_VIEW)),
    session: AsyncSession = Depends(get_db_session),
) -> Any:
    """Spesifik bir backup/restore iş emrini getirir."""
    repo = SystemJobRepository(session)
    job = await repo.get_by_id(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job
