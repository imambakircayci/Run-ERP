"""Serbest satış faturası: başlıkta cari/para/kur/vade; satırda malzeme snapshot; sipariş FK isteğe bağlı.

Revision ID: 20260501_01
Revises: 20260428_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260501_01"
down_revision: str | None = "20260428_01"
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
                f'''
                ALTER TABLE "{s}".sales_invoice_headers
                ADD COLUMN IF NOT EXISTS partner_id UUID REFERENCES "{s}".partners(id) ON DELETE RESTRICT
                '''
            )
        )
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_invoice_headers
                ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3) NOT NULL DEFAULT 'TRY',
                ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(18, 6),
                ADD COLUMN IF NOT EXISTS exchange_rate_date DATE,
                ADD COLUMN IF NOT EXISTS due_date DATE
                '''
            )
        )
        op.execute(
            sa.text(
                f'''
                UPDATE "{s}".sales_invoice_headers inv
                SET
                    partner_id = o.partner_id,
                    currency_code = COALESCE(NULLIF(TRIM(o.currency_code), ''), 'TRY'),
                    exchange_rate = o.exchange_rate,
                    exchange_rate_date = o.exchange_rate_date,
                    due_date = o.due_date
                FROM "{s}".sales_order_headers o
                WHERE inv.sales_order_id = o.id AND inv.partner_id IS NULL
                '''
            )
        )
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_invoice_headers ALTER COLUMN sales_order_id DROP NOT NULL'))
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_invoice_lines
                ADD COLUMN IF NOT EXISTS line_no INTEGER NOT NULL DEFAULT 1,
                ADD COLUMN IF NOT EXISTS material_id UUID REFERENCES "{s}".material_master(id) ON DELETE RESTRICT,
                ADD COLUMN IF NOT EXISTS unit_of_measure_id UUID REFERENCES "{s}".units_of_measure(id) ON DELETE RESTRICT,
                ADD COLUMN IF NOT EXISTS unit_price NUMERIC(18, 4),
                ADD COLUMN IF NOT EXISTS line_discount_percent NUMERIC(9, 4),
                ADD COLUMN IF NOT EXISTS line_discount_amount NUMERIC(18, 4),
                ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
                ADD COLUMN IF NOT EXISTS otv_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
                ADD COLUMN IF NOT EXISTS material_number_snapshot VARCHAR(40),
                ADD COLUMN IF NOT EXISTS material_name_snapshot VARCHAR(200),
                ADD COLUMN IF NOT EXISTS material_type_snapshot VARCHAR(40),
                ADD COLUMN IF NOT EXISTS description_snapshot TEXT
                '''
            )
        )
        op.execute(
            sa.text(
                f'''
                UPDATE "{s}".sales_invoice_lines il
                SET
                    line_no = sl.line_no,
                    material_id = sl.material_id,
                    unit_of_measure_id = sl.unit_of_measure_id,
                    unit_price = sl.unit_price,
                    line_discount_percent = sl.line_discount_percent,
                    line_discount_amount = sl.line_discount_amount,
                    vat_rate = sl.vat_rate,
                    otv_rate = sl.otv_rate,
                    material_number_snapshot = sl.material_number_snapshot,
                    material_name_snapshot = sl.material_name_snapshot,
                    material_type_snapshot = sl.material_type_snapshot,
                    description_snapshot = sl.description_snapshot
                FROM "{s}".sales_order_lines sl
                WHERE il.sales_order_line_id = sl.id
                '''
            )
        )
        op.execute(
            sa.text(f'ALTER TABLE "{s}".sales_invoice_lines ALTER COLUMN sales_order_line_id DROP NOT NULL')
        )
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_invoice_headers
                ALTER COLUMN partner_id SET NOT NULL
                '''
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_{s}_sales_inv_hdr_partner ON "{s}".sales_invoice_headers (partner_id)'
            )
        )
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_invoice_lines
                DROP CONSTRAINT IF EXISTS ck_sales_inv_line_qty_source
                '''
            )
        )
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".sales_invoice_lines
                ADD CONSTRAINT ck_sales_inv_line_qty_source CHECK (
                    quantity > 0
                    AND (
                        sales_order_line_id IS NOT NULL
                        OR (
                            material_id IS NOT NULL
                            AND unit_of_measure_id IS NOT NULL
                        )
                    )
                )
                '''
            )
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_{s}_sales_inv_line_material ON "{s}".sales_invoice_lines (material_id)'
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(
            sa.text(
                f'ALTER TABLE "{s}".sales_invoice_lines DROP CONSTRAINT IF EXISTS ck_sales_inv_line_qty_source'
            )
        )
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_{s}_sales_inv_line_material'))
        op.execute(sa.text(f'DROP INDEX IF EXISTS "{s}".ix_{s}_sales_inv_hdr_partner'))
        op.execute(sa.text(f'DELETE FROM "{s}".sales_invoice_lines WHERE sales_order_line_id IS NULL'))
        op.execute(sa.text(f'DELETE FROM "{s}".sales_invoice_headers WHERE sales_order_id IS NULL'))
        op.execute(
            sa.text(f'ALTER TABLE "{s}".sales_invoice_lines ALTER COLUMN sales_order_line_id SET NOT NULL')
        )
        for col in (
            "description_snapshot",
            "material_type_snapshot",
            "material_name_snapshot",
            "material_number_snapshot",
            "otv_rate",
            "vat_rate",
            "line_discount_amount",
            "line_discount_percent",
            "unit_price",
            "unit_of_measure_id",
            "material_id",
            "line_no",
        ):
            op.execute(sa.text(f'ALTER TABLE "{s}".sales_invoice_lines DROP COLUMN IF EXISTS {col}'))
        op.execute(sa.text(f'ALTER TABLE "{s}".sales_invoice_headers ALTER COLUMN sales_order_id SET NOT NULL'))
        for col in ("due_date", "exchange_rate_date", "exchange_rate", "currency_code", "partner_id"):
            op.execute(sa.text(f'ALTER TABLE "{s}".sales_invoice_headers DROP COLUMN IF EXISTS {col}'))
