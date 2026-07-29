"""Admin yedekleme/geri yükleme iş emirleri uçları.

Listeleme → PERM_ADMIN_VIEW (salt okunur).
Oluşturma → PERM_ADMIN_MANAGE (super_admin + step-up).
"""

import json
import subprocess
import asyncio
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
from app.repositories.tenant_repository import TenantRepository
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
    await session.commit()
    
    # Arka planda yedekleme/geri yükleme işlemini başlat
    if job.job_type in (JobType.BACKUP_FULL, JobType.BACKUP_TENANT):
        background_tasks.add_task(execute_backup, job.id, job.job_type, job.target_tenant_schema)
    elif job.job_type in (JobType.RESTORE_FULL, JobType.RESTORE_TENANT):
        background_tasks.add_task(execute_restore, job.id, job.job_type, job.target_snapshot_id, job.target_tenant_schema)
        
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
        
        if job_type == JobType.BACKUP_TENANT and tenant_schema:
            cmd_pg = f"pg_dump -h {db_host} -p {db_port} -U {db_user} -n {tenant_schema} -F c {db_name}"
            tags = [f"tenant:{tenant_schema}", "tenant-backup"]
            filename = f"tenant_{tenant_schema}_{job_id}.dump"
        else:
            cmd_pg = f"pg_dump -h {db_host} -p {db_port} -U {db_user} -F c {db_name}"
            tags = ["full-backup"]
            filename = f"full_backup_{job_id}.dump"
            
        logs += f"Veritabanı yedeği alınıyor ve Cloudflare R2'ye yükleniyor (stream)...\n"
        
        restic_cmd = f"restic backup --stdin --stdin-filename {filename}"
        for tag in tags:
            restic_cmd += f" --tag {tag}"

        full_cmd = f"set -o pipefail; {cmd_pg} | {restic_cmd}"

        p = await asyncio.create_subprocess_shell(
            full_cmd, env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, executable='/bin/bash'
        )
        
        out, err = await p.communicate()
        out_text = out.decode('utf-8', errors='ignore') if out else ""
        err_text = err.decode('utf-8', errors='ignore') if err else ""
        
        if p.returncode != 0:
            logs += f"\nİşlem Hatası (Kodu {p.returncode}):\n{err_text}\n{out_text}"
            raise Exception("Yedekleme işlemi başarısız oldu.")
        else:
            logs += "\n" + out_text + "\n" + err_text + "\nVeritabanı yedeği ve R2 yüklemesi başarıyla tamamlandı."
            
            # Eski yedekleri silme (Sadece son 1 tanesini tut)
            prune_tag = f"tenant:{tenant_schema}" if (job_type == JobType.BACKUP_TENANT and tenant_schema) else "full-backup"
            prune_cmd = f"restic forget --group-by tags --tag {prune_tag} --keep-last 1 --prune"
            p_prune = await asyncio.create_subprocess_shell(
                prune_cmd, env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, executable='/bin/bash'
            )
            out_p, err_p = await p_prune.communicate()
            if p_prune.returncode == 0:
                logs += "\nEski yedekler başarıyla temizlendi (--keep-last 1)."
            else:
                logs += f"\nEski yedekler temizlenirken uyarı/hata oluştu: {err_p.decode('utf-8', errors='ignore')}"
                
            status_val = JobStatus.COMPLETED
            
    except Exception as e:
        logs += f"\nBeklenmeyen Hata: {str(e)}"
        status_val = JobStatus.FAILED
    finally:
        async with AsyncSessionFactory() as session:
            await session.execute(update(SystemJob).where(SystemJob.id == job_id).values(status=status_val, logs=logs, completed_at=datetime.datetime.utcnow()))
            await session.commit()

async def execute_restore(job_id: uuid.UUID, job_type: JobType, target_snapshot_id: str, tenant_schema: str | None):
    logs = "Geri yükleme başlatılıyor...\n"
    status_val = JobStatus.PROCESSING
    
    async with AsyncSessionFactory() as session:
        await session.execute(update(SystemJob).where(SystemJob.id == job_id).values(status=status_val, started_at=datetime.datetime.utcnow()))
        await session.commit()
        
    try:
        db_user = os.getenv("POSTGRES_USER", "erp_admin")
        db_pass = os.getenv("POSTGRES_PASSWORD", "Dvu4p6Jt3G7TKCrV3Gar")
        db_name = os.getenv("POSTGRES_DB", "kobi_erp")
        db_host = os.getenv("POSTGRES_HOST", "db")
        db_port = os.getenv("POSTGRES_PORT", "5432")
        
        env = os.environ.copy()
        env["PGPASSWORD"] = db_pass
        
        logs += "Snapshot detayları alınıyor...\n"
        p_ls = await asyncio.create_subprocess_exec("restic", "ls", "--json", target_snapshot_id, env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        out_ls, err_ls = await p_ls.communicate()
        if p_ls.returncode != 0:
            raise Exception("restic ls başarısız: " + err_ls.decode('utf-8', errors='ignore'))
        class FakeResult: pass
        ls_result = FakeResult()
        ls_result.stdout = out_ls.decode('utf-8', errors='ignore')
        
        target_path = None
        for line in ls_result.stdout.strip().split('\n'):
            if not line.strip(): continue
            try:
                data = json.loads(line)
                if data.get("type") == "file" and data.get("path"):
                    target_path = data["path"]
                    break
            except Exception:
                pass
                
        if not target_path:
            raise Exception("Snapshot içerisinde geçerli bir yedek dosyası bulunamadı.")
            
        logs += f"Dosya ({target_path}) Cloudflare R2'den çekilip geri yükleniyor (stream)...\n"
        
        restic_dump_cmd = f"restic dump {target_snapshot_id} {target_path}"
        
        if job_type == JobType.RESTORE_TENANT and tenant_schema:
            pg_restore_cmd = f"pg_restore -h {db_host} -p {db_port} -U {db_user} -d {db_name} --clean --if-exists --no-owner --no-acl -n {tenant_schema}"
        else:
            pg_restore_cmd = f"pg_restore -h {db_host} -p {db_port} -U {db_user} -d {db_name} --clean --if-exists --no-owner --no-acl"
            
        full_cmd = f"set -o pipefail; {restic_dump_cmd} | {pg_restore_cmd}"

        p = await asyncio.create_subprocess_shell(
            full_cmd, env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, executable='/bin/bash'
        )
        
        out, err = await p.communicate()
        
        out_text = out.decode('utf-8', errors='ignore') if out else ""
        err_text = err.decode('utf-8', errors='ignore') if err else ""
        
        if p.returncode != 0:
            logs += f"\nİşlem Hatası/Uyarısı (Kodu {p.returncode}):\n{err_text}\n{out_text}"
            if "fatal" in err_text.lower() or "error" in err_text.lower() or p.returncode not in [0, 1]:
                # pg_restore bazen uyarılar için 1 dönebilir, bu yüzden sadece error/fatal varsa veya exit code > 1 ise patlat.
                raise Exception("Geri yükleme işlemi başarısız oldu.")
            
        logs += "\n" + out_text + "\n" + err_text + "\nGeri yükleme işlemi başarıyla tamamlandı."
        status_val = JobStatus.COMPLETED
        
    except Exception as e:
        logs += f"\nBeklenmeyen Hata: {str(e)}"
        status_val = JobStatus.FAILED
    finally:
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


@router.delete("/snapshots/{snapshot_id}")
async def delete_snapshot(
    snapshot_id: str,
    principal: Principal | None = Depends(require_admin_permission(rbac.PERM_ADMIN_MANAGE)),
) -> Any:
    """
    Belirtilen Restic snapshot'ını siler ve R2 deposundan fiziksel olarak temizler (--prune).
    """
    try:
        # Önce snapshot'ı unut (forget), sonra fiziksel olarak veriyi sil (prune)
        subprocess.run(
            ["restic", "forget", snapshot_id, "--prune"],
            check=True,
            capture_output=True,
            text=True
        )
        return {"success": True, "message": "Yedek başarıyla silindi."}
    except subprocess.CalledProcessError as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Yedek silinirken hata oluştu: {e.stderr}"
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
    
    tenant_repo = TenantRepository(session)
    tenants = await tenant_repo.get_all_tenants()
    tenant_map = {t.schema_name: t.name for t in tenants}
    
    for job in jobs:
        if job.target_tenant_schema:
            setattr(job, "target_tenant_name", tenant_map.get(job.target_tenant_schema))
            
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
