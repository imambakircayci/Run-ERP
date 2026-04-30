"""sales_delivery_headers: irsaliye referansı ve lojistik alanları

Revision ID: 20260428_01
Revises: 20260427_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260428_01"
down_revision: str | None = "20260427_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    alters = [
        'ADD COLUMN IF NOT EXISTS reference_no VARCHAR(128)',
        'ADD COLUMN IF NOT EXISTS transport_method VARCHAR(30)',
        'ADD COLUMN IF NOT EXISTS driver_name VARCHAR(120)',
        'ADD COLUMN IF NOT EXISTS driver_phone VARCHAR(40)',
        'ADD COLUMN IF NOT EXISTS vehicle_plate VARCHAR(32)',
        'ADD COLUMN IF NOT EXISTS vehicle_type VARCHAR(64)',
        'ADD COLUMN IF NOT EXISTS package_count NUMERIC(18,4)',
        'ADD COLUMN IF NOT EXISTS gross_weight_kg NUMERIC(18,4)',
        'ADD COLUMN IF NOT EXISTS volume_m3 NUMERIC(18,4)',
    ]
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        for alt in alters:
            op.execute(sa.text(f'ALTER TABLE "{s}".sales_delivery_headers {alt}'))


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    cols = [
        "reference_no",
        "transport_method",
        "driver_name",
        "driver_phone",
        "vehicle_plate",
        "vehicle_type",
        "package_count",
        "gross_weight_kg",
        "volume_m3",
    ]
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        for c in cols:
            op.execute(sa.text(f'ALTER TABLE "{s}".sales_delivery_headers DROP COLUMN IF EXISTS {c}'))
