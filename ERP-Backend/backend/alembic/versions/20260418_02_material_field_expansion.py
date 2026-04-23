"""material_master genişletme + alternatif / müşteri / fiyat geçmişi tabloları

Revision ID: 20260418_02
Revises: 20260418_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260418_02"
down_revision: str | None = "20260418_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _material_master_alters(schema: str) -> list[str]:
    s = schema
    return [
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS weight_net NUMERIC(10,4)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS weight_gross NUMERIC(10,4)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS volume NUMERIC(10,6)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS length NUMERIC(10,2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS width NUMERIC(10,2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS height NUMERIC(10,2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS package_type VARCHAR(40)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS units_per_package INTEGER',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS customs_tariff_number VARCHAR(12)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS country_of_origin VARCHAR(2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS import_duty_rate NUMERIC(5,2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS shelf_life_days INTEGER',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS expiry_tracking_enabled '
        f"BOOLEAN NOT NULL DEFAULT false",
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS min_remaining_shelf_life_pct NUMERIC(5,2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS storage_temperature_min NUMERIC(5,1)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS storage_temperature_max NUMERIC(5,1)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS humidity_min NUMERIC(5,1)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS humidity_max NUMERIC(5,1)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS storage_conditions TEXT',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS hazardous_material BOOLEAN NOT NULL DEFAULT false',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS hazardous_class VARCHAR(20)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS quality_inspection_required '
        f"BOOLEAN NOT NULL DEFAULT false",
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS inspection_type VARCHAR(20)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS certificate_required BOOLEAN NOT NULL DEFAULT false',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS tolerance_plus NUMERIC(5,2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS tolerance_minus NUMERIC(5,2)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS purchase_blocked BOOLEAN NOT NULL DEFAULT false',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS sales_blocked BOOLEAN NOT NULL DEFAULT false',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS production_blocked BOOLEAN NOT NULL DEFAULT false',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS discontinuation_date DATE',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS abc_class VARCHAR(1)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS xyz_class VARCHAR(1)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS image_url VARCHAR(500)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS thumbnail_url VARCHAR(500)',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS document_urls JSONB',
        f'ALTER TABLE "{s}".material_master ADD COLUMN IF NOT EXISTS gl_accounts JSONB',
    ]


def _create_child_tables(schema: str) -> list[str]:
    s = schema
    return [
        f"""
        CREATE TABLE IF NOT EXISTS "{s}".material_alternatives (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
            alternative_material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
            priority INTEGER NOT NULL DEFAULT 0,
            substitution_mode VARCHAR(20) NOT NULL DEFAULT 'EQUIVALENT',
            notes TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """,
        f'CREATE UNIQUE INDEX IF NOT EXISTS uq_material_alternative_pair ON '
        f'"{s}".material_alternatives (material_id, alternative_material_id)',
        f'CREATE INDEX IF NOT EXISTS ix_material_alternatives_material_id ON "{s}".material_alternatives (material_id)',
        f"""
        CREATE TABLE IF NOT EXISTS "{s}".material_customers (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
            partner_id UUID NOT NULL REFERENCES "{s}".partners(id) ON DELETE CASCADE,
            customer_material_code VARCHAR(60) NOT NULL,
            customer_material_name VARCHAR(200),
            notes TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """,
        f'CREATE UNIQUE INDEX IF NOT EXISTS uq_material_customer_pair ON '
        f'"{s}".material_customers (material_id, partner_id)',
        f'CREATE INDEX IF NOT EXISTS ix_material_customers_material_id ON "{s}".material_customers (material_id)',
        f"""
        CREATE TABLE IF NOT EXISTS "{s}".material_price_history (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            material_id UUID NOT NULL REFERENCES "{s}".material_master(id) ON DELETE CASCADE,
            effective_date DATE NOT NULL,
            unit_price NUMERIC(18,4) NOT NULL,
            currency VARCHAR(3) NOT NULL DEFAULT 'TRY',
            source VARCHAR(40) NOT NULL DEFAULT 'MANUAL',
            reference_id UUID,
            notes TEXT,
            created_by UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """,
        f'CREATE INDEX IF NOT EXISTS ix_material_price_history_material_id ON '
        f'"{s}".material_price_history (material_id)',
        f'CREATE INDEX IF NOT EXISTS ix_material_price_history_effective_date ON '
        f'"{s}".material_price_history (material_id, effective_date DESC)',
    ]


def _drop_child_tables(schema: str) -> list[str]:
    s = schema
    return [
        f'DROP TABLE IF EXISTS "{s}".material_price_history CASCADE',
        f'DROP TABLE IF EXISTS "{s}".material_customers CASCADE',
        f'DROP TABLE IF EXISTS "{s}".material_alternatives CASCADE',
    ]


def _material_master_drop_columns(schema: str) -> list[str]:
    s = schema
    cols = [
        "gl_accounts",
        "document_urls",
        "thumbnail_url",
        "image_url",
        "xyz_class",
        "abc_class",
        "discontinuation_date",
        "production_blocked",
        "sales_blocked",
        "purchase_blocked",
        "tolerance_minus",
        "tolerance_plus",
        "certificate_required",
        "inspection_type",
        "quality_inspection_required",
        "hazardous_class",
        "hazardous_material",
        "storage_conditions",
        "humidity_max",
        "humidity_min",
        "storage_temperature_max",
        "storage_temperature_min",
        "min_remaining_shelf_life_pct",
        "expiry_tracking_enabled",
        "shelf_life_days",
        "import_duty_rate",
        "country_of_origin",
        "customs_tariff_number",
        "units_per_package",
        "package_type",
        "height",
        "width",
        "length",
        "volume",
        "weight_gross",
        "weight_net",
    ]
    return [f'ALTER TABLE "{s}".material_master DROP COLUMN IF EXISTS {c}' for c in cols]


def upgrade() -> None:
    op.execute(sa.text("CREATE EXTENSION IF NOT EXISTS pgcrypto"))
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        for stmt in _material_master_alters(schema_name):
            op.execute(sa.text(stmt))
        for stmt in _create_child_tables(schema_name):
            op.execute(sa.text(stmt))


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        for stmt in _drop_child_tables(schema_name):
            op.execute(sa.text(stmt))
        for stmt in _material_master_drop_columns(schema_name):
            op.execute(sa.text(stmt))
