"""ARQ worker: toplu malzeme içe aktarma işleri."""

from __future__ import annotations

import uuid

from arq.connections import RedisSettings

from app.core.config import get_settings
from app.services.material_import_job_service import execute_material_import_job


async def run_material_bulk_import_job(ctx: object, tenant_id: str, schema_name: str, job_id: str) -> None:
    await execute_material_import_job(
        tenant_id=uuid.UUID(tenant_id),
        schema_name=schema_name,
        job_id=uuid.UUID(job_id),
    )


class WorkerSettings:
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    functions = [run_material_bulk_import_job]
