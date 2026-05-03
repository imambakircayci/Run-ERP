"""BOM: geçerlilik tarihleri, revizyon notu, bom_revision_log tablosu

Revision ID: 20260503_03
Revises: 20260503_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260503_03"
down_revision: str | None = "20260503_02"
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
            f'ALTER TABLE "{s}".bom_headers ADD COLUMN IF NOT EXISTS valid_from DATE',
            f'ALTER TABLE "{s}".bom_headers ADD COLUMN IF NOT EXISTS valid_to DATE',
            f'ALTER TABLE "{s}".bom_headers ADD COLUMN IF NOT EXISTS revision_note TEXT',
            f"""
            CREATE TABLE IF NOT EXISTS "{s}".bom_revision_log (
                id UUID NOT NULL PRIMARY KEY,
                bom_header_id UUID NOT NULL
                    REFERENCES "{s}".bom_headers(id) ON DELETE CASCADE,
                version INTEGER NOT NULL,
                note TEXT,
                created_by UUID REFERENCES "{s}".users(id) ON DELETE SET NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """,
            f'CREATE INDEX IF NOT EXISTS ix_{s.replace("-", "_")}_bom_rev_hdr '
            f'ON "{s}".bom_revision_log (bom_header_id)',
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
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".bom_revision_log'))
        for col in ("revision_note", "valid_to", "valid_from"):
            op.execute(sa.text(f'ALTER TABLE "{s}".bom_headers DROP COLUMN IF EXISTS {col}'))
