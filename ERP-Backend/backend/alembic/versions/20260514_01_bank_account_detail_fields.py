"""bank_accounts: kurum / şube / hesap detay alanları

Revision ID: 20260514_01
Revises: 20260506_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260514_01"
down_revision: str | None = "20260506_01"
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
                f'ALTER TABLE "{s}".bank_accounts '
                'ADD COLUMN IF NOT EXISTS bank_name VARCHAR(255)',
            ),
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".bank_accounts '
                'ADD COLUMN IF NOT EXISTS bank_branch_name VARCHAR(255)',
            ),
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".bank_accounts '
                'ADD COLUMN IF NOT EXISTS bank_branch_code VARCHAR(64)',
            ),
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".bank_accounts '
                'ADD COLUMN IF NOT EXISTS account_number VARCHAR(64)',
            ),
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".bank_accounts '
                'ADD COLUMN IF NOT EXISTS swift_bic VARCHAR(11)',
            ),
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".bank_accounts '
                'ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3)',
            ),
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".bank_accounts '
                'ADD COLUMN IF NOT EXISTS notes TEXT',
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'ALTER TABLE "{s}".bank_accounts DROP COLUMN IF EXISTS notes'))
        op.execute(sa.text(f'ALTER TABLE "{s}".bank_accounts DROP COLUMN IF EXISTS currency_code'))
        op.execute(sa.text(f'ALTER TABLE "{s}".bank_accounts DROP COLUMN IF EXISTS swift_bic'))
        op.execute(sa.text(f'ALTER TABLE "{s}".bank_accounts DROP COLUMN IF EXISTS account_number'))
        op.execute(sa.text(f'ALTER TABLE "{s}".bank_accounts DROP COLUMN IF EXISTS bank_branch_code'))
        op.execute(sa.text(f'ALTER TABLE "{s}".bank_accounts DROP COLUMN IF EXISTS bank_branch_name'))
        op.execute(sa.text(f'ALTER TABLE "{s}".bank_accounts DROP COLUMN IF EXISTS bank_name'))
