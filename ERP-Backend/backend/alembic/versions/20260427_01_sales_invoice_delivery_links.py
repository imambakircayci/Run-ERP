"""tenant şemalarına sales_invoice_delivery_links tablosu

Revision ID: 20260427_01
Revises: 07f6c2bf1db3
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260427_01"
down_revision: str | None = "07f6c2bf1db3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(
            sa.text(
                f"""
                CREATE TABLE IF NOT EXISTS "{s}".sales_invoice_delivery_links (
                    id UUID NOT NULL PRIMARY KEY,
                    sales_invoice_id UUID NOT NULL
                        REFERENCES "{s}".sales_invoice_headers(id) ON DELETE CASCADE,
                    sales_delivery_id UUID NOT NULL
                        REFERENCES "{s}".sales_delivery_headers(id) ON DELETE RESTRICT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT uq_invoice_delivery_link UNIQUE (sales_invoice_id, sales_delivery_id)
                )
                """
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_{s}_inv_del_link_invoice '
                f'ON "{s}".sales_invoice_delivery_links (sales_invoice_id)'
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_{s}_inv_del_link_delivery '
                f'ON "{s}".sales_invoice_delivery_links (sales_delivery_id)'
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".sales_invoice_delivery_links CASCADE'))
