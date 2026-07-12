"""SAT currency_code onarımı — drift olan tenant şemalarına ekle (idempotent).

20260520_02 bu sütunu eklemeliydi ama bazı tenant şemalarında uygulanmadan kaldı
(çok-kiracılı migration zamanlaması). Bu onarım, tüm tenant şemalarına idempotent
olarak ekler; eksik olan yerlerde sipariş onayı (SAT üretimi) 500 veriyordu.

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
                f'ALTER TABLE "{s}".purchase_requisition_headers '
                f"ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3) NOT NULL DEFAULT 'TRY'",
            ),
        )


def downgrade() -> None:
    # Onarım migration'ı; geri alma 20260520_02'ye bırakılır (no-op).
    pass
