"""ebelge_incoming_matches tablosu — gelen e-fatura ↔ satınalma eşleştirme kaydı

Revision ID: 20260527_06
Revises: 20260527_05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260527_06"
down_revision: str | None = "20260527_05"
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
                CREATE TABLE IF NOT EXISTS "{s}".ebelge_incoming_matches (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    incoming_uuid VARCHAR(64) NOT NULL,
                    invoice_no VARCHAR(64),
                    supplier_vkn VARCHAR(11),
                    supplier_name VARCHAR(255),
                    issue_date DATE,
                    currency VARCHAR(3) NOT NULL DEFAULT 'TRY',
                    payable_amount NUMERIC(18, 2),
                    status VARCHAR(16) NOT NULL,
                    partner_id UUID,
                    receipt_group_id UUID,
                    primary_receipt_id UUID,
                    line_map JSONB,
                    note TEXT,
                    created_by UUID,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT uq_ebelge_incoming_match_uuid UNIQUE (incoming_uuid)
                )
                """,
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_ebelge_incoming_match_vkn '
                f'ON "{s}".ebelge_incoming_matches (supplier_vkn)'
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_ebelge_incoming_match_status '
                f'ON "{s}".ebelge_incoming_matches (status)'
            )
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".ebelge_incoming_matches CASCADE'))
