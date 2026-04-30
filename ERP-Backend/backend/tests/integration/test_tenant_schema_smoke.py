"""
Tenant şema yaşam döngüsü: CREATE SCHEMA → TenantBase tabloları → doğrulama → DROP CASCADE.

Üretimdeki tenant slug kuralı: tenant_[a-f0-9]{8,32}
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

from app.db.base import TenantBase

import app.models  # noqa: F401 — TenantBase.metadata

pytestmark = pytest.mark.integration


@pytest.mark.asyncio
async def test_create_tenant_schema_and_tables_roundtrip(integration_engine) -> None:
    suffix = uuid.uuid4().hex[:12]
    schema = f"tenant_{suffix}"
    try:
        async with integration_engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema}"'))
            await conn.execute(text(f'SET search_path TO "{schema}"'))
            await conn.run_sync(TenantBase.metadata.create_all)
            await conn.execute(text("SET search_path TO public"))

        async with integration_engine.connect() as conn:
            r = await conn.execute(
                text(
                    f'SELECT COUNT(*) FROM information_schema.tables '
                    f"WHERE table_schema = :s AND table_name = 'branches'",
                ),
                {"s": schema},
            )
            assert (r.scalar_one() or 0) >= 1
    finally:
        async with integration_engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
