"""Üretim planlama: parent/root sipariş snapshot, birim barkod tablosu.

Revision ID: 20260511_01
Revises: 20260510_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260511_01"
down_revision: str | None = "20260510_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        safe = s.replace("-", "_")
        stmts = [
            f"""
            ALTER TABLE "{s}".production_orders
                ADD COLUMN IF NOT EXISTS parent_production_order_id UUID
                    REFERENCES "{s}".production_orders(id) ON DELETE SET NULL
            """,
            f"""
            ALTER TABLE "{s}".production_orders
                ADD COLUMN IF NOT EXISTS root_production_order_id UUID
                    REFERENCES "{s}".production_orders(id) ON DELETE SET NULL
            """,
            f"""
            ALTER TABLE "{s}".production_orders
                ADD COLUMN IF NOT EXISTS production_level INTEGER NOT NULL DEFAULT 0
            """,
            f"""
            ALTER TABLE "{s}".production_orders
                ADD COLUMN IF NOT EXISTS sales_order_document_no_snapshot VARCHAR(64)
            """,
            f"""
            ALTER TABLE "{s}".production_orders
                ADD COLUMN IF NOT EXISTS sales_order_line_no_snapshot INTEGER
            """,
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_parent ON "{s}".production_orders (parent_production_order_id)',
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_root ON "{s}".production_orders (root_production_order_id)',
            f"""
            CREATE TABLE IF NOT EXISTS "{s}".production_order_units (
                id UUID NOT NULL PRIMARY KEY,
                production_order_id UUID NOT NULL
                    REFERENCES "{s}".production_orders(id) ON DELETE CASCADE,
                unit_index INTEGER NOT NULL,
                quantity NUMERIC(18, 4) NOT NULL DEFAULT 1,
                barcode_value VARCHAR(80) NOT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
                confirmed_at TIMESTAMPTZ,
                confirmed_by UUID,
                note TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                CONSTRAINT uq_{safe}_pou_order_idx UNIQUE (production_order_id, unit_index),
                CONSTRAINT uq_{safe}_pou_barcode UNIQUE (barcode_value)
            )
            """,
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_pou_order ON "{s}".production_order_units (production_order_id)',
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_pou_barcode ON "{s}".production_order_units (barcode_value)',
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_pou_status ON "{s}".production_order_units (status)',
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
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".production_order_units'))
        op.execute(
            sa.text(
                f"""
                ALTER TABLE "{s}".production_orders
                    DROP COLUMN IF EXISTS parent_production_order_id,
                    DROP COLUMN IF EXISTS root_production_order_id,
                    DROP COLUMN IF EXISTS production_level,
                    DROP COLUMN IF EXISTS sales_order_document_no_snapshot,
                    DROP COLUMN IF EXISTS sales_order_line_no_snapshot
                """
            ),
        )
