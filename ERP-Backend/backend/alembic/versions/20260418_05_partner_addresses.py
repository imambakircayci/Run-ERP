"""partner_addresses tablosu + JSONB adres backfill

Revision ID: 20260418_05
Revises: 20260418_04
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260418_05"
down_revision: str | None = "20260418_04"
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
                CREATE TABLE IF NOT EXISTS "{s}".partner_addresses (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    partner_id UUID NOT NULL
                        REFERENCES "{s}".partners(id) ON DELETE CASCADE,
                    address_type VARCHAR(20) NOT NULL,
                    label VARCHAR(128) NOT NULL,
                    address_line1 VARCHAR(512) NOT NULL,
                    address_line2 VARCHAR(512),
                    district VARCHAR(128) NOT NULL,
                    city VARCHAR(128) NOT NULL,
                    postal_code VARCHAR(32),
                    country VARCHAR(2) NOT NULL,
                    phone VARCHAR(64),
                    contact_name VARCHAR(255),
                    is_default_delivery BOOLEAN NOT NULL DEFAULT false,
                    is_active BOOLEAN NOT NULL DEFAULT true,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_partner_addresses_partner_id ON "{s}".partner_addresses(partner_id)'
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_partner_addresses_type ON "{s}".partner_addresses(address_type)'
            )
        )

        cnt = bind.execute(sa.text(f'SELECT COUNT(*) FROM "{s}".partner_addresses')).scalar() or 0
        if int(cnt) > 0:
            continue

        op.execute(
            sa.text(
                f"""
                INSERT INTO "{s}".partner_addresses (
                    partner_id, address_type, label, address_line1, address_line2,
                    district, city, postal_code, country, phone, contact_name,
                    is_default_delivery, is_active
                )
                SELECT
                    p.id,
                    CASE upper(trim(coalesce(elem->>'type', 'OTHER')))
                        WHEN 'INVOICE' THEN 'BILLING'
                        WHEN 'DELIVERY' THEN 'DELIVERY'
                        WHEN 'HQ' THEN 'BRANCH'
                        WHEN 'BILLING' THEN 'BILLING'
                        WHEN 'BRANCH' THEN 'BRANCH'
                        WHEN 'OTHER' THEN 'OTHER'
                        ELSE 'OTHER'
                    END,
                    left(coalesce(nullif(trim(elem->>'label'), ''), 'Adres'), 128),
                    left(coalesce(nullif(trim(elem->>'line1'), ''), '-'), 512),
                    nullif(left(trim(coalesce(elem->>'line2', '')), 512), ''),
                    left(coalesce(nullif(trim(elem->>'district'), ''), '-'), 128),
                    left(coalesce(nullif(trim(elem->>'city'), ''), '-'), 128),
                    nullif(left(trim(coalesce(elem->>'postal_code', '')), 32), ''),
                    upper(left(coalesce(nullif(trim(elem->>'country'), ''), 'TR'), 2)),
                    nullif(left(trim(coalesce(elem->>'phone', '')), 64), ''),
                    nullif(left(trim(coalesce(elem->>'contact_name', '')), 255), ''),
                    coalesce((elem->>'is_default_delivery')::boolean, false),
                    true
                FROM "{s}".partners p,
                    jsonb_array_elements(coalesce(p.addresses, '[]'::jsonb)) AS elem
                WHERE jsonb_typeof(coalesce(p.addresses, '[]'::jsonb)) = 'array'
                  AND jsonb_array_length(coalesce(p.addresses, '[]'::jsonb)) > 0
                """
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".partner_addresses CASCADE'))
