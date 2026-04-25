"""partners: kredi limiti kolonları + JSONB backfill

Revision ID: 20260418_06
Revises: 20260418_05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260418_06"
down_revision: str | None = "20260418_05"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _target_schemas() -> list[str]:
    """partners tablosu public şemada yok; yalnızca tenant şemaları."""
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
            sa.text(f'ALTER TABLE "{s}".partners ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(18,2)')
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".partners ADD COLUMN IF NOT EXISTS credit_limit_currency '
                f"VARCHAR(3) NOT NULL DEFAULT 'TRY'"
            )
        )
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".partners ADD COLUMN IF NOT EXISTS credit_blocked BOOLEAN '
                f"NOT NULL DEFAULT false"
            )
        )
        op.execute(
            sa.text(
                f"""
                UPDATE "{s}".partners p
                SET credit_limit = (p.customer_json->>'credit_limit')::numeric
                WHERE p.customer_json ? 'credit_limit'
                  AND p.customer_json->>'credit_limit' IS NOT NULL
                  AND trim(p.customer_json->>'credit_limit') <> ''
                  AND p.credit_limit IS NULL
                """
            )
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'ALTER TABLE "{s}".partners DROP COLUMN IF EXISTS credit_limit'))
        op.execute(sa.text(f'ALTER TABLE "{s}".partners DROP COLUMN IF EXISTS credit_limit_currency'))
        op.execute(sa.text(f'ALTER TABLE "{s}".partners DROP COLUMN IF EXISTS credit_blocked'))
