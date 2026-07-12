"""ebelge_integrators (public) + ebelge_settings: integrator_id + generic kimlik alanları

Revision ID: 20260523_02
Revises: 20260523_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260523_02"
down_revision: str | None = "20260523_01"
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


_RENAMES = (
    ("nes_vkn", "vkn"),
    ("nes_username", "username"),
    ("nes_password_enc", "password_enc"),
    ("nes_api_key_enc", "api_key_enc"),
)


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            CREATE TABLE IF NOT EXISTS public.ebelge_integrators (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                name VARCHAR(255) NOT NULL,
                provider_code VARCHAR(32) NOT NULL,
                environment VARCHAR(8) NOT NULL DEFAULT 'test',
                base_url VARCHAR(512),
                default_username VARCHAR(255),
                default_password_enc VARCHAR(512),
                default_api_key_enc VARCHAR(512),
                default_sender_alias VARCHAR(255),
                default_mailbox_alias VARCHAR(255),
                is_active BOOLEAN NOT NULL DEFAULT true,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """,
        ),
    )
    for s in _target_schemas():
        for old, new in _RENAMES:
            op.execute(
                sa.text(
                    f"""
                    DO $$
                    BEGIN
                        IF EXISTS (
                            SELECT 1 FROM information_schema.columns
                            WHERE table_schema = '{s}' AND table_name = 'ebelge_settings'
                              AND column_name = '{old}'
                        ) AND NOT EXISTS (
                            SELECT 1 FROM information_schema.columns
                            WHERE table_schema = '{s}' AND table_name = 'ebelge_settings'
                              AND column_name = '{new}'
                        ) THEN
                            ALTER TABLE "{s}".ebelge_settings RENAME COLUMN {old} TO {new};
                        END IF;
                    END $$;
                    """,
                ),
            )
        op.execute(
            sa.text(f'ALTER TABLE "{s}".ebelge_settings ADD COLUMN IF NOT EXISTS integrator_id UUID'),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'ALTER TABLE "{s}".ebelge_settings DROP COLUMN IF EXISTS integrator_id'))
        for old, new in _RENAMES:
            op.execute(
                sa.text(
                    f"""
                    DO $$
                    BEGIN
                        IF EXISTS (
                            SELECT 1 FROM information_schema.columns
                            WHERE table_schema = '{s}' AND table_name = 'ebelge_settings'
                              AND column_name = '{new}'
                        ) THEN
                            ALTER TABLE "{s}".ebelge_settings RENAME COLUMN {new} TO {old};
                        END IF;
                    END $$;
                    """,
                ),
            )
    op.execute(sa.text("DROP TABLE IF EXISTS public.ebelge_integrators CASCADE"))
