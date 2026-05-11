"""Boş birleştirme: üretim/satın alma kafası (20260513_01) ile banka detay (20260514_01).

Revision ID: 20260515_01
Revises: 20260513_01, 20260514_01
"""

from collections.abc import Sequence

revision: str = "20260515_01"
down_revision: str | tuple[str, ...] | None = ("20260513_01", "20260514_01")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
