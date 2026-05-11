"""SAS ve MAK satırlarında şube/depo alanları.

Revision ID: 20260512_01
Revises: 20260509_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260512_01"
down_revision: str | None = "20260509_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _ix_name(schema_name: str, suffix: str) -> str:
    return f"ix_{schema_name.replace('-', '_')}_{suffix}"


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        stmts = [
            f'ALTER TABLE "{s}".purchase_order_lines ADD COLUMN IF NOT EXISTS branch_id UUID',
            f'ALTER TABLE "{s}".purchase_order_lines ADD COLUMN IF NOT EXISTS warehouse_id UUID',
            f'ALTER TABLE "{s}".purchase_receipt_lines ADD COLUMN IF NOT EXISTS branch_id UUID',
            f'ALTER TABLE "{s}".purchase_receipt_lines ADD COLUMN IF NOT EXISTS warehouse_id UUID',
            f"""
            UPDATE "{s}".purchase_order_lines l
            SET branch_id = h.branch_id
            FROM "{s}".purchase_order_headers h
            WHERE l.header_id = h.id AND l.branch_id IS NULL
            """,
            f"""
            UPDATE "{s}".purchase_order_lines l
            SET warehouse_id = h.warehouse_id
            FROM "{s}".purchase_order_headers h
            WHERE l.header_id = h.id AND l.warehouse_id IS NULL
            """,
            f"""
            UPDATE "{s}".purchase_receipt_lines l
            SET warehouse_id = h.warehouse_id
            FROM "{s}".purchase_receipt_headers h
            WHERE l.header_id = h.id AND l.warehouse_id IS NULL
            """,
            f"""
            UPDATE "{s}".purchase_receipt_lines l
            SET branch_id = w.branch_id
            FROM "{s}".purchase_receipt_headers h
            JOIN "{s}".warehouses w ON w.id = h.warehouse_id
            WHERE l.header_id = h.id AND l.branch_id IS NULL
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_order_lines ADD CONSTRAINT fk_purchase_order_lines_branch_id
            FOREIGN KEY (branch_id) REFERENCES "{s}".branches(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_order_lines ADD CONSTRAINT fk_purchase_order_lines_warehouse_id
            FOREIGN KEY (warehouse_id) REFERENCES "{s}".warehouses(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_receipt_lines ADD CONSTRAINT fk_purchase_receipt_lines_branch_id
            FOREIGN KEY (branch_id) REFERENCES "{s}".branches(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_receipt_lines ADD CONSTRAINT fk_purchase_receipt_lines_warehouse_id
            FOREIGN KEY (warehouse_id) REFERENCES "{s}".warehouses(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
            f'CREATE INDEX IF NOT EXISTS {_ix_name(s, "po_line_branch")} ON "{s}".purchase_order_lines (branch_id)',
            f'CREATE INDEX IF NOT EXISTS {_ix_name(s, "po_line_wh")} ON "{s}".purchase_order_lines (warehouse_id)',
            f'CREATE INDEX IF NOT EXISTS {_ix_name(s, "pr_line_branch")} ON "{s}".purchase_receipt_lines (branch_id)',
            f'CREATE INDEX IF NOT EXISTS {_ix_name(s, "pr_line_wh")} ON "{s}".purchase_receipt_lines (warehouse_id)',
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
        stmts = [
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_line_wh")}',
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_line_branch")}',
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "po_line_wh")}',
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "po_line_branch")}',
            f'ALTER TABLE "{s}".purchase_receipt_lines DROP COLUMN IF EXISTS warehouse_id',
            f'ALTER TABLE "{s}".purchase_receipt_lines DROP COLUMN IF EXISTS branch_id',
            f'ALTER TABLE "{s}".purchase_order_lines DROP COLUMN IF EXISTS warehouse_id',
            f'ALTER TABLE "{s}".purchase_order_lines DROP COLUMN IF EXISTS branch_id',
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))
