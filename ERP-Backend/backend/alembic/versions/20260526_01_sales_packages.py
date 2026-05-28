"""sales_packages + sales_package_lines — satış paketi (set / kit) tanımı

Malzeme bundle'ı (DYNAMIC/STATIC) ve mal hareketi mekanizmasından bağımsız,
salt satış tarafı paket tanımı. Her tenant şemasında oluşturulur.

Revision ID: 20260526_01
Revises: 20260525_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260526_01"
down_revision: str | None = "20260525_01"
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
                CREATE TABLE IF NOT EXISTS "{s}".sales_packages (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    package_no VARCHAR(40) NOT NULL,
                    name VARCHAR(200) NOT NULL,
                    name_auto_generated BOOLEAN NOT NULL DEFAULT false,
                    name_template VARCHAR(200),
                    description TEXT,
                    status VARCHAR(20) NOT NULL DEFAULT 'draft',
                    currency_code VARCHAR(3) NOT NULL DEFAULT 'TRY',
                    base_price NUMERIC(18,4),
                    valid_from DATE,
                    valid_to DATE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    created_by UUID,
                    updated_by UUID,
                    CONSTRAINT uq_sales_packages_no UNIQUE (package_no)
                )
                """,
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_sales_packages_status '
                f'ON "{s}".sales_packages(status)',
            ),
        )
        op.execute(
            sa.text(
                f"""
                CREATE TABLE IF NOT EXISTS "{s}".sales_package_lines (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    package_id UUID NOT NULL
                        REFERENCES "{s}".sales_packages(id) ON DELETE CASCADE,
                    line_no INTEGER NOT NULL,
                    material_id UUID NOT NULL
                        REFERENCES "{s}".material_master(id) ON DELETE RESTRICT,
                    quantity NUMERIC(18,4) NOT NULL,
                    uom_id UUID NOT NULL REFERENCES "{s}".units_of_measure(id),
                    unit_price NUMERIC(18,4),
                    discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
                    is_mandatory BOOLEAN NOT NULL DEFAULT true,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
                """,
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_sales_package_lines_package_id '
                f'ON "{s}".sales_package_lines(package_id)',
            ),
        )
        op.execute(
            sa.text(
                f'CREATE INDEX IF NOT EXISTS ix_sales_package_lines_material_id '
                f'ON "{s}".sales_package_lines(material_id)',
            ),
        )


def downgrade() -> None:
    for s in _target_schemas():
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".sales_package_lines CASCADE'))
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".sales_packages CASCADE'))
