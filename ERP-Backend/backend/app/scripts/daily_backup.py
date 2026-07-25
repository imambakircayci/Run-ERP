import asyncio
import uuid
from sqlalchemy import select
from app.db.session import AsyncSessionFactory
from app.models.tenant import Tenant
from app.models.system_job import SystemJob, JobType, JobStatus
from app.api.v1.admin_backups import execute_backup

async def main():
    print("Günlük yedekleme görevi başlatıldı...")
    
    async with AsyncSessionFactory() as session:
        # Tüm aktif firmaları (tenant) çek
        result = await session.execute(select(Tenant).where(Tenant.is_active == True))
        tenants = result.scalars().all()
        
        # 1. Her firma için ayrı yedek oluştur
        for tenant in tenants:
            print(f"Firma yedeği kuyruğa alınıyor: {tenant.name} ({tenant.schema_name})")
            job = SystemJob(
                job_type=JobType.BACKUP_TENANT,
                target_tenant_schema=tenant.schema_name,
                status=JobStatus.PENDING,
            )
            session.add(job)
            await session.commit()
            
            # Yedeği çalıştır (asenkron olarak bekleyerek sırayla almasını sağlıyoruz ki sunucu yorulmasın)
            print(f"[{tenant.name}] Yedekleniyor...")
            await execute_backup(job.id, job.job_type, job.target_tenant_schema)
            print(f"[{tenant.name}] Yedekleme tamamlandı.")
            
        # 2. Tam Sistem Yedeği oluştur
        print("Tam sistem yedeği kuyruğa alınıyor...")
        full_job = SystemJob(
            job_type=JobType.BACKUP_FULL,
            status=JobStatus.PENDING,
        )
        session.add(full_job)
        await session.commit()
        
        print("[Tam Sistem] Yedekleniyor...")
        await execute_backup(full_job.id, full_job.job_type, None)
        print("[Tam Sistem] Yedekleme tamamlandı.")




    print("Tüm günlük yedekleme işlemleri başarıyla tamamlandı!")

if __name__ == "__main__":
    asyncio.run(main())
