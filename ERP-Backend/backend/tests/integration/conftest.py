"""
Entegrasyon testleri — ortam: INTEGRATION_DATABASE_URL (postgresql+asyncpg://...).

Birim testlerden ayrı tutulur; URL tanımlı değilse @pytest.mark.integration testleri skip edilir.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

INTEGRATION_DATABASE_URL_ENV = "INTEGRATION_DATABASE_URL"


def _integration_url_or_skip() -> str:
    url = os.environ.get(INTEGRATION_DATABASE_URL_ENV, "").strip()
    if not url:
        pytest.skip(
            f"{INTEGRATION_DATABASE_URL_ENV} tanımlı değil — entegrasyon testi atlandı. "
            "Ayrıntı: tests/integration/README.md",
        )
    if "+asyncpg" not in url and url.startswith("postgresql://"):
        pytest.skip(
            "INTEGRATION_DATABASE_URL async sürücü ile olmalı: postgresql+asyncpg://...",
        )
    return url


@pytest.fixture
async def integration_engine() -> AsyncIterator[AsyncEngine]:
    """Her test için ayrı engine (NullPool); testler arası kalıntı bağlantı bırakmaz."""
    url = _integration_url_or_skip()
    engine = create_async_engine(url, poolclass=NullPool, pool_pre_ping=True)
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.fixture
async def integration_session(integration_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Otomatik commit yok; test içinde begin/commit veya rollback siz kontrol edersiniz."""
    factory = async_sessionmaker(integration_engine, expire_on_commit=False, class_=AsyncSession)
    async with factory() as session:
        yield session
