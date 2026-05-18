"""SAT: purchase_requisition_headers.priority (yuksek/normal/dusuk).

Revision ID: 20260519_02
Revises: 20260519_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260519_02"
down_revision: str | None = "20260519_01"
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
                f"ADD COLUMN IF NOT EXISTS priority VARCHAR(10) NOT NULL DEFAULT 'normal'",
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
                f"DROP COLUMN IF EXISTS priority",
            ),
        )
