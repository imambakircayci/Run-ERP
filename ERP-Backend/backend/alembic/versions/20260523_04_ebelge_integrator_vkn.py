"""ebelge_integrators: auth_url kaldır, default_vkn ekle (NES auth = API key Bearer)

Revision ID: 20260523_04
Revises: 20260523_03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260523_04"
down_revision: str | None = "20260523_03"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(sa.text('ALTER TABLE public.ebelge_integrators ADD COLUMN IF NOT EXISTS default_vkn VARCHAR(11)'))
    op.execute(sa.text('ALTER TABLE public.ebelge_integrators DROP COLUMN IF EXISTS auth_url'))


def downgrade() -> None:
    op.execute(sa.text('ALTER TABLE public.ebelge_integrators ADD COLUMN IF NOT EXISTS auth_url VARCHAR(512)'))
    op.execute(sa.text('ALTER TABLE public.ebelge_integrators DROP COLUMN IF EXISTS default_vkn'))
