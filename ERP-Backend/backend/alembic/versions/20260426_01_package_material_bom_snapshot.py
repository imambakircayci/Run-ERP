"""Paket kartı: iskonto, montaj, iç not; BOM satırı unit_price_snapshot

Revision ID: 20260426_01
Revises: 20260420_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260426_01"
down_revision: str | None = "20260420_01"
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
            f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS '
            "sales_discount_rate NUMERIC(5,2) NOT NULL DEFAULT 0",
            f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS assembly_duration NUMERIC(10,2)',
            f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS assembly_duration_unit VARCHAR(20)',
            f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS internal_note TEXT',
            f'ALTER TABLE "{s}".bom_lines ADD COLUMN IF NOT EXISTS unit_price_snapshot NUMERIC(18,4)',
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        for col in (
            "unit_price_snapshot",
            "internal_note",
            "assembly_duration_unit",
            "assembly_duration",
            "sales_discount_rate",
        ):
            if col == "unit_price_snapshot":
                op.execute(sa.text(f'ALTER TABLE "{s}".bom_lines DROP COLUMN IF EXISTS {col}'))
            else:
                op.execute(sa.text(f'ALTER TABLE "{s}".material_master DROP COLUMN IF EXISTS {col}'))
