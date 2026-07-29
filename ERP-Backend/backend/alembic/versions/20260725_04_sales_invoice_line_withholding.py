"""sales_invoice_lines: KDV tevkifat kodu (GİB e-Fatura)

Revision ID: 20260725_04
Revises: 20260725_03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260725_04"
down_revision: str | None = "20260725_03"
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
                f'ALTER TABLE "{schema_name}".sales_invoice_lines '
                "ADD COLUMN IF NOT EXISTS withholding_tax_code VARCHAR(10)",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        op.execute(
            sa.text(f'ALTER TABLE "{schema_name}".sales_invoice_lines DROP COLUMN IF EXISTS withholding_tax_code'),
        )
