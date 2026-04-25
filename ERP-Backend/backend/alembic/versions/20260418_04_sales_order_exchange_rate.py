"""sales_order_headers: kur sabitleme (exchange_rate, exchange_rate_date)

Revision ID: 20260418_04
Revises: 20260418_03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260418_04"
down_revision: str | None = "20260418_03"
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
                f'ALTER TABLE "{s}".sales_order_headers ADD COLUMN IF NOT EXISTS '
                f"exchange_rate NUMERIC(18,6)"
            )
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".sales_order_headers ADD COLUMN IF NOT EXISTS '
                f"exchange_rate_date DATE"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_order_headers DROP COLUMN IF EXISTS exchange_rate'))
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_order_headers DROP COLUMN IF EXISTS exchange_rate_date'))
