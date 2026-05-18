"""SAS: purchase_order_headers.delivery_date (teslim tarihi).

Revision ID: 20260519_03
Revises: 20260519_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260519_03"
down_revision: str | None = "20260519_02"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        op.execute(
            sa.text(
                f'ALTER TABLE "{schema_name}".purchase_order_headers '
                f"ADD COLUMN IF NOT EXISTS delivery_date DATE",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        op.execute(
            sa.text(
                f'ALTER TABLE "{schema_name}".purchase_order_headers '
                f"DROP COLUMN IF EXISTS delivery_date",
            ),
        )
