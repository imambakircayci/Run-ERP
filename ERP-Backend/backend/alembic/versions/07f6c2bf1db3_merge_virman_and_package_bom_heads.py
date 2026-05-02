"""Boş birleştirme düğümü: satın alma zinciri (20260425_06) ile paket/BOM snapshot (20260426_01).

Revision ID: 07f6c2bf1db3
Revises: 20260425_06, 20260426_01
Create Date: 2026-04-26 13:02:55.655701
"""

from collections.abc import Sequence

revision: str = "07f6c2bf1db3"
down_revision: str | tuple[str, ...] | None = ("20260425_06", "20260426_01")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
