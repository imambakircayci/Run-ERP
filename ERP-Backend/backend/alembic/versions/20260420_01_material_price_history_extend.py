"""material_price_history: olay türü, iş ortağı, miktar, MAP snapshot

Revision ID: 20260420_01
Revises: 20260419_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260420_01"
down_revision: str | None = "20260419_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        stmts = [
            f'''ALTER TABLE "{s}".material_price_history ADD COLUMN IF NOT EXISTS '''
            '''entry_kind VARCHAR(40) NOT NULL DEFAULT 'manual_form' ''',
            f'''ALTER TABLE "{s}".material_price_history ADD COLUMN IF NOT EXISTS '''
            f'''partner_id UUID REFERENCES "{s}".partners(id) ON DELETE SET NULL''',
            f'''ALTER TABLE "{s}".material_price_history ADD COLUMN IF NOT EXISTS '''
            '''quantity NUMERIC(18,4)''',
            f'''ALTER TABLE "{s}".material_price_history ADD COLUMN IF NOT EXISTS '''
            '''moving_average_unit_price NUMERIC(18,4)''',
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_material_price_history_partner_id ON '
                f'"{s}".material_price_history (partner_id)',
            ),
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}"."ix_material_price_history_partner_id"'))
        for col in ("moving_average_unit_price", "quantity", "partner_id", "entry_kind"):
            op.execute(sa.text(f'ALTER TABLE "{s}".material_price_history DROP COLUMN IF EXISTS {col}'))
