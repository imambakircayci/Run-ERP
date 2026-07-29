"""branches: e-Belge gönderen (supplier) kimlik + adres alanları

Revision ID: 20260725_03
Revises: 20260725_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260725_03"
down_revision: str | None = "20260725_02"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COLUMNS = (
    "legal_name VARCHAR(512)",
    "tax_office VARCHAR(255)",
    "address_line TEXT",
    "city VARCHAR(128)",
    "district VARCHAR(128)",
    "postal_code VARCHAR(16)",
    "country VARCHAR(2)",
)


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        for coldef in _COLUMNS:
            op.execute(sa.text(f'ALTER TABLE "{schema_name}".branches ADD COLUMN IF NOT EXISTS {coldef}'))


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        for coldef in _COLUMNS:
            col = coldef.split()[0]
            op.execute(sa.text(f'ALTER TABLE "{schema_name}".branches DROP COLUMN IF EXISTS {col}'))
