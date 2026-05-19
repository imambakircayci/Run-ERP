"""sales_invoice_order_links tablosu — fatura/sipariş çoklu bağlantı

Revision ID: 20260521_02
Revises: 20260521_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260521_02"
down_revision: str | None = "20260521_01"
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
                f"""
                CREATE TABLE IF NOT EXISTS "{s}".sales_invoice_order_links (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    sales_invoice_id UUID NOT NULL
                        REFERENCES "{s}".sales_invoice_headers(id) ON DELETE CASCADE,
                    sales_order_id UUID NOT NULL
                        REFERENCES "{s}".sales_order_headers(id) ON DELETE CASCADE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT uq_invoice_order_link UNIQUE (sales_invoice_id, sales_order_id)
                )
                """,
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_sales_invoice_order_links_invoice '
                f'ON "{s}".sales_invoice_order_links(sales_invoice_id)',
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_sales_invoice_order_links_order '
                f'ON "{s}".sales_invoice_order_links(sales_order_id)',
            ),
        )
        # Mevcut faturalar: tekil sales_order_id'den link satırı türet.
        op.execute(
            sa.text(
                f"""
                INSERT INTO "{s}".sales_invoice_order_links (sales_invoice_id, sales_order_id)
                SELECT h.id, h.sales_order_id
                FROM "{s}".sales_invoice_headers h
                WHERE h.sales_order_id IS NOT NULL
                ON CONFLICT (sales_invoice_id, sales_order_id) DO NOTHING
                """,
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".sales_invoice_order_links CASCADE'))
