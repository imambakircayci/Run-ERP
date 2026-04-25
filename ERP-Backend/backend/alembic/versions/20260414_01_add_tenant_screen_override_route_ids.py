"""add tenant screen override route ids

Revision ID: 20260414_01
Revises:
Create Date: 2026-04-14 14:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "20260414_01"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # create_all ile tablo zaten güncel olabilir; Docker entrypoint önce create_all sonra alembic çalıştırır.
    op.execute(
        """
        ALTER TABLE public.tenants
        ADD COLUMN IF NOT EXISTS screen_override_route_ids JSONB NOT NULL DEFAULT '[]'::jsonb
        """,
    )


def downgrade() -> None:
    op.execute("ALTER TABLE public.tenants DROP COLUMN IF EXISTS screen_override_route_ids")
