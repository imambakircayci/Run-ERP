"""sales_order_lines: ÖTV oranı (otv_rate)

Revision ID: 20260418_03
Revises: 20260418_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260418_03"
down_revision: str | None = "20260418_02"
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
                f'ALTER TABLE "{s}".sales_order_lines ADD COLUMN IF NOT EXISTS '
                f"otv_rate NUMERIC(5,2) NOT NULL DEFAULT 0"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_order_lines DROP COLUMN IF EXISTS otv_rate'))
