#!/bin/sh
set -e
cd /app

bootstrap_schema() {
  echo "[entrypoint] Public şema (SQLAlchemy create_all)…"
  python -c "
import asyncio
import app.models  # noqa: F401 — modelleri metadata'ya yükle
from app.db.base import Base
from app.db.session import engine

async def _go() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

asyncio.run(_go())
"
}

if [ "${SKIP_DB_BOOTSTRAP:-0}" != "1" ]; then
  bootstrap_schema
fi

if [ "${SKIP_DB_MIGRATE:-0}" = "1" ]; then
  echo "[entrypoint] SKIP_DB_MIGRATE=1 — migration atlandı."
else
  echo "[entrypoint] Alembic: upgrade heads…"
  alembic upgrade heads
fi

exec "$@"
