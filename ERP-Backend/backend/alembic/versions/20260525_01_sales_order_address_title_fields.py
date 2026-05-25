"""sales_order_headers: teslimat adresi / başlık / özel durum ayrı kolonlar

Önceden bu bilgiler `notes` içine birleştiriliyordu; artık ayrı saklanır
(sipariş "Genel notlar" alanı temiz kalsın).

Revision ID: 20260525_01
Revises: 20260523_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260525_01"
down_revision: str | None = "20260523_02"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_COLUMNS: tuple[tuple[str, str], ...] = (
    ("ship_to_address_snapshot", "TEXT"),
    ("order_title", "VARCHAR(200)"),
    ("special_case_code", "VARCHAR(50)"),
    ("special_case_note", "TEXT"),
)


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        for col, col_type in _COLUMNS:
            op.execute(
                sa.text(
                    f'ALTER TABLE "{s}".sales_order_headers '
                    f"ADD COLUMN IF NOT EXISTS {col} {col_type}"
                )
            )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        for col, _col_type in _COLUMNS:
            op.execute(
                sa.text(
                    f'ALTER TABLE "{s}".sales_order_headers '
                    f"DROP COLUMN IF EXISTS {col}"
                )
            )
