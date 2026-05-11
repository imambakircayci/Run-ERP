"""Çoklu MAK için tedarikçi fatura grup alanları.

Revision ID: 20260509_01
Revises: 20260507_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260509_01"
down_revision: str | None = "20260507_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _ix_name(schema_name: str, suffix: str) -> str:
    return f"ix_{schema_name.replace('-', '_')}_{suffix}"


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        stmts = [
            f"""
            ALTER TABLE "{s}".purchase_receipt_headers
            ADD COLUMN IF NOT EXISTS supplier_purchase_invoice_group_id UUID
            """,
            f"""
            ALTER TABLE "{s}".purchase_receipt_headers
            ADD COLUMN IF NOT EXISTS supplier_purchase_invoice_primary_receipt_id UUID
                REFERENCES "{s}".purchase_receipt_headers(id) ON DELETE SET NULL
            """,
            f"""
            CREATE INDEX IF NOT EXISTS {_ix_name(s, 'pr_hdr_supp_inv_group')}
            ON "{s}".purchase_receipt_headers (supplier_purchase_invoice_group_id)
            """,
            f"""
            CREATE INDEX IF NOT EXISTS {_ix_name(s, 'pr_hdr_supp_inv_primary')}
            ON "{s}".purchase_receipt_headers (supplier_purchase_invoice_primary_receipt_id)
            """,
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        stmts = [
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_hdr_supp_inv_primary")}',
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_hdr_supp_inv_group")}',
            f'ALTER TABLE "{s}".purchase_receipt_headers '
            f"DROP COLUMN IF EXISTS supplier_purchase_invoice_primary_receipt_id",
            f'ALTER TABLE "{s}".purchase_receipt_headers '
            f"DROP COLUMN IF EXISTS supplier_purchase_invoice_group_id",
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))
