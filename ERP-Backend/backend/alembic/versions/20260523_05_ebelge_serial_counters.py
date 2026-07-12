"""ebelge_serial_counters tablosu — tenant başına e-Belge seri sayaçları

Revision ID: 20260523_05
Revises: 20260523_04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260523_05"
down_revision: str | None = "20260523_04"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _target_schemas() -> list[str]:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    schemas: set[str] = set()
    for (schema_name,) in rows:
        if schema_name and schema_name != "public":
            schemas.add(schema_name)
    return sorted(schemas)


def upgrade() -> None:
    for s in _target_schemas():
        op.execute(
            sa.text(
                f"""
                CREATE TABLE IF NOT EXISTS "{s}".ebelge_serial_counters (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    prefix VARCHAR(3) NOT NULL,
                    year INTEGER NOT NULL,
                    last_number BIGINT NOT NULL DEFAULT 0,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT uq_ebelge_serial_prefix_year UNIQUE (prefix, year)
                )
                """,
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".ebelge_serial_counters CASCADE'))
