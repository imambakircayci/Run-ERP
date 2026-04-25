"""sales_order_headers: teklif referansı (quote_reference, quote_date)

Revision ID: 20260418_07
Revises: 20260418_06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260418_07"
down_revision: str | None = "20260418_06"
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
                f"quote_reference VARCHAR(100)"
            )
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".sales_order_headers ADD COLUMN IF NOT EXISTS '
                f"quote_date DATE"
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_order_headers DROP COLUMN IF EXISTS quote_reference'))
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_order_headers DROP COLUMN IF EXISTS quote_date'))
