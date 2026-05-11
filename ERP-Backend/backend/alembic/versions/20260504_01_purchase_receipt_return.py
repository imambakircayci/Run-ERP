"""Mal kabul iade akışı: kind + source_purchase_receipt_id alanları.

`purchase_receipt_headers` ve `purchase_receipt_lines` tablolarına satınalma
iade faturası (MIA / SAFI) için ayırıcı (`kind`) ve kaynak SAF / satır
bağlantısı eklenir. Mevcut mal kabul kayıtları varsayılan olarak
``kind='STANDARD'`` ile uyumlu kalır; iade akışı yalnızca yeni belgelerde
``kind='RETURN'`` üretir.

Revision ID: 20260504_01
Revises: 20260503_03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260504_01"
down_revision: str | None = "20260503_03"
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
            f"""
            ALTER TABLE "{s}".purchase_receipt_headers
            ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'STANDARD'
            """,
            f"""
            ALTER TABLE "{s}".purchase_receipt_headers
            ADD COLUMN IF NOT EXISTS source_purchase_receipt_id UUID
                REFERENCES "{s}".purchase_receipt_headers(id) ON DELETE RESTRICT
            """,
            f"""
            CREATE INDEX IF NOT EXISTS {_ix_name(s, 'pr_hdr_kind')}
            ON "{s}".purchase_receipt_headers (kind)
            """,
            f"""
            CREATE INDEX IF NOT EXISTS {_ix_name(s, 'pr_hdr_src')}
            ON "{s}".purchase_receipt_headers (source_purchase_receipt_id)
            """,
            f"""
            ALTER TABLE "{s}".purchase_receipt_lines
            ADD COLUMN IF NOT EXISTS source_purchase_receipt_line_id UUID
                REFERENCES "{s}".purchase_receipt_lines(id) ON DELETE SET NULL
            """,
            f"""
            CREATE INDEX IF NOT EXISTS {_ix_name(s, 'pr_line_src')}
            ON "{s}".purchase_receipt_lines (source_purchase_receipt_line_id)
            """,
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
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_line_src")}',
            f'ALTER TABLE "{s}".purchase_receipt_lines '
            f"DROP COLUMN IF EXISTS source_purchase_receipt_line_id",
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_hdr_src")}',
            f'DROP INDEX IF EXISTS "{s}".{_ix_name(s, "pr_hdr_kind")}',
            f'ALTER TABLE "{s}".purchase_receipt_headers '
            f"DROP COLUMN IF EXISTS source_purchase_receipt_id",
            f'ALTER TABLE "{s}".purchase_receipt_headers DROP COLUMN IF EXISTS kind',
        ]
        for stmt in stmts:
            op.execute(sa.text(stmt))
