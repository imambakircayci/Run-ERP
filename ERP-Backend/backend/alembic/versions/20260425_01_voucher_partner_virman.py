"""voucher_entry_headers: cari virman — counterparty_partner_id

Revision ID: 20260425_01
Revises: 20260420_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260425_01"
down_revision: str | None = "20260420_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _target_schemas() -> list[str]:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    schemas: set[str] = set()
    for (schema_name,) in rows:
        if schema_name and schema_name != "public":
            schemas.add(schema_name)
    return sorted(schemas)


def upgrade() -> None:
    for s in _target_schemas():
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".voucher_entry_headers '
                f"ADD COLUMN IF NOT EXISTS counterparty_partner_id UUID "
                f'REFERENCES "{s}".partners(id) ON DELETE SET NULL'
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_voucher_entry_headers_counterparty_partner_id '
                f'ON "{s}".voucher_entry_headers (counterparty_partner_id)'
            )
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(
            sa.text(
                f'DROP INDEX IF EXISTS "{s}".ix_voucher_entry_headers_counterparty_partner_id',
            )
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".voucher_entry_headers DROP COLUMN IF EXISTS counterparty_partner_id',
            )
        )
