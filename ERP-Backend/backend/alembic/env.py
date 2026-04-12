"""Alembic multi-tenant migration environment.

İki mod destekler:
  1. Public şema migration'ları  (varsayılan)
  2. Tenant şema migration'ları  (--x schema_name=tenant_xxx ile çalıştırılır)

Kullanım:
  # Public tablolar için
  alembic upgrade head

  # Tek bir tenant şeması için
  alembic -x schema_name=tenant_abc123 upgrade head
"""

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool, text
from sqlalchemy.ext.asyncio import async_engine_from_config

from app.core.config import get_settings
from app.db.base import Base, TenantBase

import app.models  # noqa: F401  — modellerin metadata'ya kaydolması için

config = context.config
settings = get_settings()

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

config.set_main_option("sqlalchemy.url", settings.sync_database_url)

schema_name = context.get_x_argument(as_dictionary=True).get("schema_name")

if schema_name:
    target_metadata = TenantBase.metadata
else:
    target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        if schema_name:
            context.execute(f'SET search_path TO "{schema_name}"')
        context.run_migrations()


def do_run_migrations(connection) -> None:  # noqa: ANN001
    if schema_name:
        connection.execute(text(f'SET search_path TO "{schema_name}"'))
        connection.dialect.default_schema_name = schema_name

    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        version_table_schema=schema_name if schema_name else "public",
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        url=settings.async_database_url,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
