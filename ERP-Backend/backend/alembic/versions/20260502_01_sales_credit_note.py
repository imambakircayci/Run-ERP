"""Satış iade faturası (CREDIT_NOTE): başlık invoice_kind, source_invoice_id; satır source_invoice_line_id; stok 603.

Revision ID: 20260502_01
Revises: 20260501_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260502_01"
down_revision: str | None = "20260501_01"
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
                ALTER TABLE "{s}".sales_invoice_headers
                ADD COLUMN IF NOT EXISTS invoice_kind VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
                ADD COLUMN IF NOT EXISTS source_invoice_id UUID REFERENCES "{s}".sales_invoice_headers(id) ON DELETE RESTRICT,
                ADD COLUMN IF NOT EXISTS return_reason TEXT
                '''
            )
        )
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_invoice_lines
                ADD COLUMN IF NOT EXISTS source_invoice_line_id UUID REFERENCES "{s}".sales_invoice_lines(id) ON DELETE RESTRICT
                '''
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_sih_source_invoice ON "{s}".sales_invoice_headers (source_invoice_id)'
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_sil_source_invoice_line ON "{s}".sales_invoice_lines (source_invoice_line_id)'
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_sil_source_invoice_line'))
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_sih_source_invoice'))
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_invoice_lines DROP COLUMN IF EXISTS source_invoice_line_id'))
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_invoice_headers
                DROP COLUMN IF EXISTS return_reason,
                DROP COLUMN IF EXISTS source_invoice_id,
                DROP COLUMN IF EXISTS invoice_kind
                '''
            )
        )
