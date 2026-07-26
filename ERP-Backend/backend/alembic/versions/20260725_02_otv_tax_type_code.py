"""material_master + sales_invoice_lines: ÖTV vergi türü kodu (GİB e-Fatura)

Revision ID: 20260725_02
Revises: a84772bc961e
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260725_02"
down_revision: str | None = "a84772bc961e"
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
                f'ALTER TABLE "{s}".material_master '
                "ADD COLUMN IF NOT EXISTS special_consumption_tax_code VARCHAR(10)",
            ),
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".sales_invoice_lines '
                "ADD COLUMN IF NOT EXISTS otv_tax_type_code VARCHAR(10)",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(
            sa.text(f'ALTER TABLE "{s}".sales_invoice_lines DROP COLUMN IF EXISTS otv_tax_type_code'),
        )
        op.execute(
            sa.text(f'ALTER TABLE "{s}".material_master DROP COLUMN IF EXISTS special_consumption_tax_code'),
        )
