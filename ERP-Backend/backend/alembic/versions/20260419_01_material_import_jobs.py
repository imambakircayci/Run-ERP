"""Tenant şemalarına material_import_jobs tablosu (toplu malzeme arka plan işi).

Revision ID: 20260419_01
Revises: 20260418_08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260419_01"
down_revision: str | None = "20260418_08"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _target_schemas() -> list[str]:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    schemas = {"public"}
    for (schema_name,) in rows:
        if schema_name:
            schemas.add(schema_name)
    return sorted(schemas)


def upgrade() -> None:
    for s in _target_schemas():
        if s == "public":
            continue
        op.execute(
            sa.text(
                f"""
                CREATE TABLE IF NOT EXISTS "{s}".material_import_jobs (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    created_by UUID NULL,
                    status VARCHAR(20) NOT NULL DEFAULT 'pending',
                    mode VARCHAR(20) NOT NULL DEFAULT 'skip_errors',
                    payload_json JSONB NOT NULL,
                    result_json JSONB NULL,
                    error_message TEXT NULL,
                    progress_current INTEGER NOT NULL DEFAULT 0,
                    progress_total INTEGER NOT NULL DEFAULT 0,
                    started_at TIMESTAMPTZ NULL,
                    finished_at TIMESTAMPTZ NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """
            ),
        )
        op.execute(
            sa.text(f'CREATE INDEX IF NOT EXISTS ix_material_import_jobs_status ON "{s}".material_import_jobs (status)'),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_material_import_jobs_created_at ON '
                f'"{s}".material_import_jobs (created_at DESC)',
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        if s == "public":
            continue
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".material_import_jobs CASCADE'))
