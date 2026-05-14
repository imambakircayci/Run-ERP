"""MAK: giriş deposu başlıktan kaldırıldı (satırda kalır).

Revision ID: 20260518_01
Revises: 20260517_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260518_01"
down_revision: str | None = "20260517_01"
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
            f"""
            UPDATE "{s}".purchase_receipt_lines l
            SET warehouse_id = h.warehouse_id
            FROM "{s}".purchase_receipt_headers h
            WHERE l.header_id = h.id AND l.warehouse_id IS NULL AND h.warehouse_id IS NOT NULL
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_receipt_headers DROP CONSTRAINT fk_purchase_receipt_headers_warehouse_id;
            EXCEPTION WHEN undefined_object THEN NULL; END $f$;
            """,
            f'ALTER TABLE "{s}".purchase_receipt_headers DROP COLUMN IF EXISTS warehouse_id',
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
            f'ALTER TABLE "{s}".purchase_receipt_headers ADD COLUMN IF NOT EXISTS warehouse_id UUID',
            f"""
            UPDATE "{s}".purchase_receipt_headers h
            SET warehouse_id = sub.wh
            FROM (
                SELECT DISTINCT ON (header_id) header_id, warehouse_id AS wh
                FROM "{s}".purchase_receipt_lines
                WHERE warehouse_id IS NOT NULL
                ORDER BY header_id, line_no
            ) sub
            WHERE h.id = sub.header_id
            """,
            f"""
            DO $f$ BEGIN
            ALTER TABLE "{s}".purchase_receipt_headers ADD CONSTRAINT fk_purchase_receipt_headers_warehouse_id
            FOREIGN KEY (warehouse_id) REFERENCES "{s}".warehouses(id) ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL; END $f$;
            """,
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))
