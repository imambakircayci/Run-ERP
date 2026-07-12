"""sales_delivery_headers: tahmini varış zamanı

Revision ID: 20260523_02
Revises: 20260523_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260523_02"
down_revision: str | None = "20260523_01"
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
                f'ALTER TABLE "{s}".sales_delivery_headers '
                f"ADD COLUMN IF NOT EXISTS estimated_arrival_at TIMESTAMPTZ"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".sales_delivery_headers '
                f"DROP COLUMN IF EXISTS estimated_arrival_at"
            )
        )
