"""Veritabanı bağlantı duman testi."""

from __future__ import annotations

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.integration


@pytest.mark.asyncio
async def test_postgresql_select_one(integration_engine) -> None:
    async with integration_engine.connect() as conn:
        assert (await conn.execute(text("SELECT 1"))).scalar_one() == 1
