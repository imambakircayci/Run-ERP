"""Boş birleştirme: üretim planlama (20260511_01) ile satın alma şube/depo (20260512_01).

Revision ID: 20260513_01
Revises: 20260511_01, 20260512_01
"""

from collections.abc import Sequence

revision: str = "20260513_01"
down_revision: str | tuple[str, ...] | None = ("20260511_01", "20260512_01")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
