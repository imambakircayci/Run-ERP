"""user notes and tasks columns

Revision ID: 20260427_01
Revises: 20260420_01
Create Date: 2026-04-27 11:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260427_01"
down_revision: str | None = "20260420_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(
            sa.text(
                f"ALTER TABLE \"{s}\".users ADD COLUMN IF NOT EXISTS notes JSONB",
            ),
        )
        op.execute(
            sa.text(
                f"ALTER TABLE \"{s}\".users ADD COLUMN IF NOT EXISTS tasks JSONB",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'ALTER TABLE "{s}".users DROP COLUMN IF EXISTS tasks'))
        op.execute(sa.text(f'ALTER TABLE "{s}".users DROP COLUMN IF EXISTS notes'))
