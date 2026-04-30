"""Bos/uyumluluk: 20260425_03 (mevcut DB damgalamalari)

Bazi ortamlarda public.alembic_version bu ID ile kaldi; repoda dosya
olmayinca `alembic upgrade head` ve backend entrypoint basarisiz olur.
Semaya zorunlu etki yok (create_all / tenant sync yeterli ise no-op).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20260425_03"
down_revision: str | None = "20260425_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Semaya ozel ekleme yok: hedef zaten baska yollarla eklendiyse veya
    # hedef kolon zaten create_all/tenant sync ile eklendiyse burada bir sey yapmaya gerek yok.
    pass


def downgrade() -> None:
    pass
