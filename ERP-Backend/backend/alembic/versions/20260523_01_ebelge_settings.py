"""ebelge_settings tablosu — tenant başına e-Belge / NES entegratör ayarları

Revision ID: 20260523_01
Revises: 20260521_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260523_01"
down_revision: str | None = "20260521_02"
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
                CREATE TABLE IF NOT EXISTS "{s}".ebelge_settings (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    environment VARCHAR(8) NOT NULL DEFAULT 'test',
                    nes_vkn VARCHAR(11),
                    nes_username VARCHAR(255),
                    nes_password_enc VARCHAR(512),
                    nes_api_key_enc VARCHAR(512),
                    sender_alias VARCHAR(255),
                    mailbox_alias VARCHAR(255),
                    einvoice_prefix VARCHAR(3) NOT NULL DEFAULT 'AAA',
                    earchive_prefix VARCHAR(3) NOT NULL DEFAULT 'EAR',
                    edespatch_prefix VARCHAR(3) NOT NULL DEFAULT 'IRS',
                    serial_year INTEGER,
                    auto_send BOOLEAN NOT NULL DEFAULT false,
                    auto_accept_incoming BOOLEAN NOT NULL DEFAULT false,
                    auto_save_incoming BOOLEAN NOT NULL DEFAULT false,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """,
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".ebelge_settings CASCADE'))
