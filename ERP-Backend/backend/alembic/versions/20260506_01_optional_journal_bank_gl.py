"""cash_journals / bank_accounts: gl_account_id isteğe bağlı (NULL izinli)

Revision ID: 20260506_01
Revises: 20260425_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260506_01"
down_revision: str | None = "20260425_01"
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
            sa.text(f'ALTER TABLE "{s}".cash_journals ALTER COLUMN gl_account_id DROP NOT NULL'),
        )
        op.execute(
            sa.text(f'ALTER TABLE "{s}".bank_accounts ALTER COLUMN gl_account_id DROP NOT NULL'),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(
            sa.text(
                f'UPDATE "{s}".cash_journals SET gl_account_id = '
                f'(SELECT id FROM "{s}".gl_accounts WHERE is_active = true LIMIT 1) '
                f"WHERE gl_account_id IS NULL",
            ),
        )
        op.execute(
            sa.text(
                f'UPDATE "{s}".bank_accounts SET gl_account_id = '
                f'(SELECT id FROM "{s}".gl_accounts WHERE is_active = true LIMIT 1) '
                f"WHERE gl_account_id IS NULL",
            ),
        )
        op.execute(
            sa.text(f'ALTER TABLE "{s}".cash_journals ALTER COLUMN gl_account_id SET NOT NULL'),
        )
        op.execute(
            sa.text(f'ALTER TABLE "{s}".bank_accounts ALTER COLUMN gl_account_id SET NOT NULL'),
        )
