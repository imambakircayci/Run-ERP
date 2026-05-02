"""İade siparişi başlığı: order_kind, source_invoice_id; satırda source_invoice_line_id.

Revision ID: 20260502_02
Revises: 20260502_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260502_02"
down_revision: str | None = "20260502_01"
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
                f'''
                ALTER TABLE "{s}".sales_order_headers
                ADD COLUMN IF NOT EXISTS order_kind VARCHAR(20) NOT NULL DEFAULT 'NORMAL',
                ADD COLUMN IF NOT EXISTS source_invoice_id UUID REFERENCES "{s}".sales_invoice_headers(id) ON DELETE SET NULL
                '''
            )
        )
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_order_lines
                ADD COLUMN IF NOT EXISTS source_invoice_line_id UUID REFERENCES "{s}".sales_invoice_lines(id) ON DELETE SET NULL
                '''
            )
        )
        op.execute(sa.text(f'CREATE INDEX IF NOT EXISTS ix_soh_source_invoice ON "{s}".sales_order_headers (source_invoice_id)'))
        op.execute(
            sa.text(f'CREATE INDEX IF NOT EXISTS ix_sol_source_inv_line ON "{s}".sales_order_lines (source_invoice_line_id)')
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_sol_source_inv_line'))
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_soh_source_invoice'))
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_order_lines DROP COLUMN IF EXISTS source_invoice_line_id'))
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_order_headers
                DROP COLUMN IF EXISTS source_invoice_id,
                DROP COLUMN IF EXISTS order_kind
                '''
            )
        )
