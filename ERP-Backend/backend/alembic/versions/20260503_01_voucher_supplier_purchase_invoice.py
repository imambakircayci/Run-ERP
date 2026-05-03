"""Voucher entry: SUPPLIER_PURCHASE_INVOICE (PI) için satınalma faturası alanları.

Revision ID: 20260503_01
Revises: 20260502_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260503_01"
down_revision: str | None = "20260502_02"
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
                ALTER TABLE "{s}".voucher_entry_headers
                ADD COLUMN IF NOT EXISTS supplier_invoice_no VARCHAR(64),
                ADD COLUMN IF NOT EXISTS supplier_invoice_date DATE,
                ADD COLUMN IF NOT EXISTS supplier_invoice_doc_kind VARCHAR(20),
                ADD COLUMN IF NOT EXISTS payment_term_days INTEGER,
                ADD COLUMN IF NOT EXISTS due_date DATE,
                ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(23, 2),
                ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2),
                ADD COLUMN IF NOT EXISTS otv_rate NUMERIC(5, 2),
                ADD COLUMN IF NOT EXISTS gross_amount NUMERIC(23, 2),
                ADD COLUMN IF NOT EXISTS linked_purchase_receipt_id UUID
                '''
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_veh_supplier_invoice_no '
                f'ON "{s}".voucher_entry_headers (supplier_invoice_no)'
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_veh_linked_purchase_receipt '
                f'ON "{s}".voucher_entry_headers (linked_purchase_receipt_id)'
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_veh_linked_purchase_receipt'))
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_veh_supplier_invoice_no'))
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".voucher_entry_headers
                DROP COLUMN IF EXISTS linked_purchase_receipt_id,
                DROP COLUMN IF EXISTS gross_amount,
                DROP COLUMN IF EXISTS otv_rate,
                DROP COLUMN IF EXISTS vat_rate,
                DROP COLUMN IF EXISTS taxable_amount,
                DROP COLUMN IF EXISTS due_date,
                DROP COLUMN IF EXISTS payment_term_days,
                DROP COLUMN IF EXISTS supplier_invoice_doc_kind,
                DROP COLUMN IF EXISTS supplier_invoice_date,
                DROP COLUMN IF EXISTS supplier_invoice_no
                '''
            )
        )
