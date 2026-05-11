"""Tedarikçi fatura satır snapshot alanları.

MAK satırındaki unit_price stok/MAP kaynağı olarak kalır. SAF kaydında girilen
birim fiyat, matrah ve vergi oranları ayrı nullable alanlarda saklanır; fatura
listesi ve salt-okunur fatura ekranı bu snapshot'ı gösterir.

Revision ID: 20260507_01
Revises: 20260504_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260507_01"
down_revision: str | None = "20260504_01"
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
                ALTER TABLE "{s}".purchase_receipt_lines
                ADD COLUMN IF NOT EXISTS supplier_invoice_unit_price NUMERIC(18, 4),
                ADD COLUMN IF NOT EXISTS supplier_invoice_line_amount NUMERIC(18, 4),
                ADD COLUMN IF NOT EXISTS supplier_invoice_vat_rate_percent NUMERIC(5, 2),
                ADD COLUMN IF NOT EXISTS supplier_invoice_additional_tax_rate_percent NUMERIC(5, 2)
                '''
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
                f'''
                ALTER TABLE "{s}".purchase_receipt_lines
                DROP COLUMN IF EXISTS supplier_invoice_additional_tax_rate_percent,
                DROP COLUMN IF EXISTS supplier_invoice_vat_rate_percent,
                DROP COLUMN IF EXISTS supplier_invoice_line_amount,
                DROP COLUMN IF EXISTS supplier_invoice_unit_price
                '''
            )
        )
