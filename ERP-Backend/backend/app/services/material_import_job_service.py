"""Toplu malzeme arka plan içe aktarma işleri."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.inventory.material_import_job import MaterialImportJob
from app.schemas.material import (
    MaterialBulkImportJobRequest,
    MaterialBulkImportResponse,
    MaterialImportJobStatusResponse,
)
from app.services.material_service import MaterialService


async def create_material_import_job(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    schema_name: str,
    user_id: uuid.UUID,
    body: MaterialBulkImportJobRequest,
) -> MaterialImportJob:
    """İş kaydı oluşturur ve ARQ kuyruğuna atar."""
    from arq import create_pool
    from arq.connections import RedisSettings

    job = MaterialImportJob(
        created_by=user_id,
        status="pending",
        mode=body.mode,
        payload_json=body.model_dump(mode="json"),
        progress_total=len(body.items),
    )
    session.add(job)
    await session.flush()
    await session.refresh(job)
    await session.commit()

    redis = await create_pool(RedisSettings.from_dsn(get_settings().redis_url))
    try:
        await redis.enqueue_job(
            "run_material_bulk_import_job",
            str(tenant_id),
            schema_name,
            str(job.id),
        )
    finally:
        await redis.close()

    return job


async def get_material_import_job(session: AsyncSession, job_id: uuid.UUID) -> MaterialImportJob | None:
    return await session.get(MaterialImportJob, job_id)


def job_to_status_response(job: MaterialImportJob) -> MaterialImportJobStatusResponse:
    result = None
    if job.result_json:
        result = MaterialBulkImportResponse.model_validate(job.result_json)
    return MaterialImportJobStatusResponse(
        id=job.id,
        status=job.status,
        mode=job.mode,
        progress_current=job.progress_current,
        progress_total=job.progress_total,
        created_at=job.created_at,
        started_at=job.started_at,
        finished_at=job.finished_at,
        error_message=job.error_message,
        result=result,
    )


async def execute_material_import_job(
    *,
    tenant_id: uuid.UUID,
    schema_name: str,
    job_id: uuid.UUID,
) -> None:
    """ARQ worker tarafından çağrılır."""
    from app.db.session import AsyncSessionFactory

    async with AsyncSessionFactory() as session:
        await session.execute(text(f'SET search_path TO "{schema_name}", public'))

        job = await session.get(MaterialImportJob, job_id)
        if not job:
            return
        if job.status != "pending":
            return

        job.status = "running"
        job.started_at = datetime.now(timezone.utc)
        job.progress_current = 0
        await session.commit()

        try:
            body = MaterialBulkImportJobRequest.model_validate(job.payload_json)
            mat = MaterialService(session)
            out = await mat.bulk_create_with_openings(
                body.items,
                body.mode,
                user_id=job.created_by,
                tenant_id=tenant_id,
            )

            job2 = await session.get(MaterialImportJob, job_id)
            if not job2:
                return
            job2.status = "completed"
            job2.result_json = out.model_dump(mode="json")
            job2.progress_current = job2.progress_total
            job2.finished_at = datetime.now(timezone.utc)
            job2.error_message = None
            await session.commit()
        except Exception as exc:  # noqa: BLE001
            await session.rollback()
            async with AsyncSessionFactory() as session2:
                await session2.execute(text(f'SET search_path TO "{schema_name}", public'))
                job3 = await session2.get(MaterialImportJob, job_id)
                if job3:
                    job3.status = "failed"
                    job3.error_message = str(exc)
                    job3.finished_at = datetime.now(timezone.utc)
                    await session2.commit()
