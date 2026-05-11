"""Üretim emirleri, bileşen snapshot ve teyit tabloları.

Revision ID: 20260510_01
Revises: 20260503_03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260510_01"
down_revision: str | None = "20260503_03"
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
            CREATE TABLE IF NOT EXISTS "{s}".production_orders (
                id UUID NOT NULL PRIMARY KEY,
                order_no VARCHAR(40) NOT NULL,
                barcode_token VARCHAR(32) NOT NULL,
                source_type VARCHAR(20) NOT NULL,
                source_sales_order_id UUID
                    REFERENCES "{s}".sales_order_headers(id) ON DELETE SET NULL,
                source_sales_order_line_id UUID
                    REFERENCES "{s}".sales_order_lines(id) ON DELETE SET NULL,
                material_id UUID NOT NULL
                    REFERENCES "{s}".material_master(id) ON DELETE RESTRICT,
                bom_header_id_snapshot UUID NOT NULL
                    REFERENCES "{s}".bom_headers(id) ON DELETE RESTRICT,
                planned_quantity NUMERIC(18, 4) NOT NULL,
                confirmed_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0,
                scrap_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0,
                status VARCHAR(30) NOT NULL DEFAULT 'PLANNED',
                priority INTEGER NOT NULL DEFAULT 0,
                target_date DATE,
                warehouse_id UUID NOT NULL
                    REFERENCES "{s}".warehouses(id) ON DELETE RESTRICT,
                notes TEXT,
                created_by UUID,
                released_at TIMESTAMPTZ,
                completed_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                CONSTRAINT uq_{safe}_production_orders_order_no UNIQUE (order_no),
                CONSTRAINT uq_{safe}_production_orders_barcode_token UNIQUE (barcode_token)
            )
            """,
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_ord_status ON "{s}".production_orders (status)',
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_ord_material ON "{s}".production_orders (material_id)',
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_ord_wh ON "{s}".production_orders (warehouse_id)',
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_ord_target ON "{s}".production_orders (target_date)',
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_ord_source_type ON "{s}".production_orders (source_type)',
            f"""
            CREATE TABLE IF NOT EXISTS "{s}".production_order_components (
                id UUID NOT NULL PRIMARY KEY,
                production_order_id UUID NOT NULL
                    REFERENCES "{s}".production_orders(id) ON DELETE CASCADE,
                line_number INTEGER NOT NULL,
                component_material_id UUID NOT NULL
                    REFERENCES "{s}".material_master(id) ON DELETE RESTRICT,
                required_quantity NUMERIC(18, 4) NOT NULL,
                issued_quantity NUMERIC(18, 4) NOT NULL DEFAULT 0,
                unit_of_measure_id UUID NOT NULL
                    REFERENCES "{s}".units_of_measure(id) ON DELETE RESTRICT,
                scrap_rate NUMERIC(9, 4) NOT NULL DEFAULT 0,
                is_critical BOOLEAN NOT NULL DEFAULT false,
                note TEXT,
                CONSTRAINT uq_{safe}_prod_comp_order_line UNIQUE (production_order_id, line_number)
            )
            """,
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_comp_order ON "{s}".production_order_components (production_order_id)',
            f"""
            CREATE TABLE IF NOT EXISTS "{s}".production_confirmations (
                id UUID NOT NULL PRIMARY KEY,
                production_order_id UUID NOT NULL
                    REFERENCES "{s}".production_orders(id) ON DELETE CASCADE,
                quantity NUMERIC(18, 4) NOT NULL,
                note TEXT,
                created_by UUID,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """,
            f'CREATE INDEX IF NOT EXISTS ix_{safe}_prod_conf_order ON "{s}".production_confirmations (production_order_id)',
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
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".production_confirmations'))
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".production_order_components'))
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".production_orders'))
