"""Destek portalı: activity_log.error_detail (yapısal hata dökümü)

Revision ID: 20260728_02
Revises: 20260728_01
Create Date: 2026-07-28

Doğrulama hataları (422) bugüne kadar `error_message` alanına düz JSON metni olarak
yazılıyordu; destek personeli "hangi alan, hangi kural, kullanıcı ne gönderdi"
sorusunu cevaplayamıyordu. Bu kolon aynı bilgiyi yapısal (JSONB) tutar.

IDEMPOTENT: açılışta `create_all` da çalıştığından kolon zaten eklenmiş olabilir.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20260728_02"
down_revision: str | None = "20260728_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE public.activity_log ADD COLUMN IF NOT EXISTS error_detail JSONB",
    )


def downgrade() -> None:
    op.execute("ALTER TABLE public.activity_log DROP COLUMN IF EXISTS error_detail")
