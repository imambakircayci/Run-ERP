"""sales_invoice_headers: e-fatura altyapı alanları

Revision ID: 20260418_08
Revises: 20260418_07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260418_08"
down_revision: str | None = "20260418_07"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        stmts = [
            f'e_invoice_uuid VARCHAR(64)',
            f'e_invoice_status VARCHAR(32)',
            f'e_invoice_sent_at TIMESTAMPTZ',
            f'e_invoice_response_at TIMESTAMPTZ',
            f'e_invoice_response_code VARCHAR(32)',
            f'e_invoice_response_note TEXT',
            f'e_invoice_type VARCHAR(32)',
        ]
        for coldef in stmts:
            op.execute(sa.text(f'ALTER TABLE "{s}".sales_invoice_headers ADD COLUMN IF NOT EXISTS {coldef}'))


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        for col in (
            "e_invoice_uuid",
            "e_invoice_status",
            "e_invoice_sent_at",
            "e_invoice_response_at",
            "e_invoice_response_code",
            "e_invoice_response_note",
            "e_invoice_type",
        ):
            op.execute(sa.text(f'ALTER TABLE "{s}".sales_invoice_headers DROP COLUMN IF EXISTS {col}'))
