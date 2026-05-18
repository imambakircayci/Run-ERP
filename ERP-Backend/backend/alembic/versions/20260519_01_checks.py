"""checks tablosu — alınan/verilen çek kayıtları

Revision ID: 20260519_01
Revises: 20260518_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260519_01"
down_revision: str | None = "20260518_01"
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
                CREATE TABLE IF NOT EXISTS "{s}".checks (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    code VARCHAR(32) NOT NULL,
                    type VARCHAR(16) NOT NULL,
                    partner_id UUID
                        REFERENCES "{s}".partners(id) ON DELETE SET NULL,
                    drawer VARCHAR(255) NOT NULL,
                    bank VARCHAR(16) NOT NULL,
                    branch VARCHAR(128),
                    account VARCHAR(64),
                    no VARCHAR(32) NOT NULL,
                    issue_date DATE NOT NULL,
                    due_date DATE NOT NULL,
                    amount NUMERIC(18,2) NOT NULL,
                    currency_code VARCHAR(3) NOT NULL DEFAULT 'TRY',
                    status VARCHAR(16) NOT NULL DEFAULT 'portfoy',
                    deposit_bank VARCHAR(16),
                    deposit_date DATE,
                    collected_date DATE,
                    protested BOOLEAN NOT NULL DEFAULT false,
                    partial_paid NUMERIC(18,2) NOT NULL DEFAULT 0,
                    endorsed_to VARCHAR(255),
                    payee VARCHAR(255),
                    note TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT checks_type_chk CHECK (type IN ('alinan','verilen')),
                    CONSTRAINT checks_status_chk CHECK (status IN ('portfoy','ibrazda','tahsil','karsiliksiz','ciro')),
                    CONSTRAINT checks_code_unique UNIQUE (code)
                )
                """,
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_checks_partner ON "{s}".checks(partner_id)',
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_checks_due_date ON "{s}".checks(due_date)',
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_checks_status ON "{s}".checks(status)',
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_checks_type ON "{s}".checks(type)',
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".checks CASCADE'))
