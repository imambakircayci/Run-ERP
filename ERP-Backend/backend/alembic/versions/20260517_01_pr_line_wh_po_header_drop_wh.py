"""SAT: depo kaleme; SAS: başlıktan depo kaldırıldı (satırda kalır).

Revision ID: 20260517_01
Revises: 20260516_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260517_01"
down_revision: str | None = "20260516_01"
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
            f'ALTER TABLE "{s}".purchase_requisition_lines ADD COLUMN IF NOT EXISTS warehouse_id UUID',
            f"""
            UPDATE "{s}".purchase_requisition_lines l
            SET warehouse_id = h.warehouse_id
            FROM "{s}".purchase_requisition_headers h
            WHERE l.header_id = h.id AND l.warehouse_id IS NULL AND h.warehouse_id IS NOT NULL
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_requisition_lines ADD CONSTRAINT fk_purchase_requisition_lines_warehouse_id
            FOREIGN KEY (warehouse_id) REFERENCES "{s}".warehouses(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
            f'CREATE INDEX IF NOT EXISTS {_ix_name(s, "pr_line_wh")} ON "{s}".purchase_requisition_lines (warehouse_id)',
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_requisition_headers DROP CONSTRAINT fk_purchase_requisition_headers_warehouse_id;
            EXCEPTION WHEN undefined_object THEN NULL; END $f$;
            """,
            f'ALTER TABLE "{s}".purchase_requisition_headers DROP COLUMN IF EXISTS warehouse_id',
            f"""
            UPDATE "{s}".purchase_order_lines l
            SET warehouse_id = h.warehouse_id
            FROM "{s}".purchase_order_headers h
            WHERE l.header_id = h.id AND l.warehouse_id IS NULL AND h.warehouse_id IS NOT NULL
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_order_headers DROP CONSTRAINT fk_purchase_order_headers_warehouse_id;
            EXCEPTION WHEN undefined_object THEN NULL; END $f$;
            """,
            f'ALTER TABLE "{s}".purchase_order_headers DROP COLUMN IF EXISTS warehouse_id',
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
            f'ALTER TABLE "{s}".purchase_order_headers ADD COLUMN IF NOT EXISTS warehouse_id UUID',
            f"""
            UPDATE "{s}".purchase_order_headers h
            SET warehouse_id = sub.wh
            FROM (
                SELECT DISTINCT ON (header_id) header_id, warehouse_id AS wh
                FROM "{s}".purchase_order_lines
                WHERE warehouse_id IS NOT NULL
                ORDER BY header_id, line_no
            ) sub
            WHERE h.id = sub.header_id
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_order_headers ADD CONSTRAINT fk_purchase_order_headers_warehouse_id
            FOREIGN KEY (warehouse_id) REFERENCES "{s}".warehouses(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
            f'ALTER TABLE "{s}".purchase_requisition_headers ADD COLUMN IF NOT EXISTS warehouse_id UUID',
            f"""
            UPDATE "{s}".purchase_requisition_headers h
            SET warehouse_id = sub.wh
            FROM (
                SELECT DISTINCT ON (header_id) header_id, warehouse_id AS wh
                FROM "{s}".purchase_requisition_lines
                WHERE warehouse_id IS NOT NULL
                ORDER BY header_id, line_no
            ) sub
            WHERE h.id = sub.header_id
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_requisition_headers ADD CONSTRAINT fk_purchase_requisition_headers_warehouse_id
            FOREIGN KEY (warehouse_id) REFERENCES "{s}".warehouses(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_line_wh")}',
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_requisition_lines DROP CONSTRAINT fk_purchase_requisition_lines_warehouse_id;
            EXCEPTION WHEN undefined_object THEN NULL; END $f$;
            """,
            f'ALTER TABLE "{s}".purchase_requisition_lines DROP COLUMN IF EXISTS warehouse_id',
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))
