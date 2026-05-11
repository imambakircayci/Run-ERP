"""Boş birleştirme: ana hat (20260515_01) ile kullanıcı not/görev kolonları (20260427_02).

Revision ID: 20260516_01
Revises: 20260515_01, 20260427_02
"""

from collections.abc import Sequence

revision: str = "20260516_01"
down_revision: str | tuple[str, ...] | None = ("20260515_01", "20260427_02")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
