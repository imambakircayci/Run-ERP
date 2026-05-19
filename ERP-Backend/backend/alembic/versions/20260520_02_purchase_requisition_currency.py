"""SAT: purchase_requisition_headers.currency_code.

Aynı zamanda 20260519_04 ile 20260520_01 head'lerini birleştirir.

Revision ID: 20260520_02
Revises: 20260519_04, 20260520_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260520_02"
down_revision: str | Sequence[str] | None = ("20260519_04", "20260520_01")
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
                f'ALTER TABLE "{schema_name}".purchase_requisition_headers '
                f"ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3) NOT NULL DEFAULT 'TRY'",
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        op.execute(
            sa.text(
                f'ALTER TABLE "{schema_name}".purchase_requisition_headers '
                f"DROP COLUMN IF EXISTS currency_code",
            ),
        )
