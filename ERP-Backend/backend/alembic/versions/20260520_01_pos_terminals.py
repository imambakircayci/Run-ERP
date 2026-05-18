"""pos_terminals tablosu — POS / kart terminali tanımları

Revision ID: 20260520_01
Revises: 20260519_03

POS fişleri standart voucher_entries (CASH_RECEIPT, EXPENSE) ile kaydedilir;
POS'a aidiyet header_text içine "POS:<code>" marker'ı ile eklenir. Ayrı bir
voucher kolonu yok — bu yaklaşım voucher tablosunu değiştirmeden POS izlemeyi
mümkün kılar.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260520_01"
down_revision: str | None = "20260519_03"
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
                CREATE TABLE IF NOT EXISTS "{s}".pos_terminals (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    code VARCHAR(32) NOT NULL,
                    name VARCHAR(255) NOT NULL,
                    bank_name VARCHAR(128),
                    terminal_no VARCHAR(32),
                    branch_id UUID NOT NULL
                        REFERENCES "{s}".branches(id) ON DELETE RESTRICT,
                    settlement_bank_account_id UUID
                        REFERENCES "{s}".bank_accounts(id) ON DELETE RESTRICT,
                    commission_type VARCHAR(8) NOT NULL DEFAULT 'rate',
                    commission_rate NUMERIC(6,3) NOT NULL DEFAULT 0,
                    commission_fixed NUMERIC(18,2) NOT NULL DEFAULT 0,
                    settlement_days INTEGER NOT NULL DEFAULT 1,
                    currency_code VARCHAR(3) NOT NULL DEFAULT 'TRY',
                    is_active BOOLEAN NOT NULL DEFAULT true,
                    note VARCHAR(512),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    CONSTRAINT pos_terminals_commission_type_chk
                        CHECK (commission_type IN ('rate','fixed')),
                    CONSTRAINT pos_terminals_code_unique UNIQUE (code)
                )
                """,
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_pos_terminals_branch '
                f'ON "{s}".pos_terminals(branch_id)',
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_pos_terminals_settlement_bank '
                f'ON "{s}".pos_terminals(settlement_bank_account_id)',
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".pos_terminals CASCADE'))
