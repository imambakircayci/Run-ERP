"""Destek portalı: activity_log/error_log.screen_path (hatanın alındığı ekran)

Revision ID: 20260729_01
Revises: 20260728_02
Create Date: 2026-07-29

Arka uç hataları yalnız API yolunu (`/api/v1/sales/orders`) biliyordu; destek
personelinin sorusu ise "kullanıcı HANGİ EKRANDAYDI". Tarayıcı bunu `X-Screen-Path`
başlığıyla gönderir, bu kolonlarda saklanır. Süreç/ekran ADI saklanmaz — okuma anında
menü kataloğundan çözülür (bkz. app/core/screen_catalog.py).

IDEMPOTENT: açılışta `create_all` da çalıştığından kolonlar zaten eklenmiş olabilir.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20260729_01"
down_revision: str | None = "20260728_02"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE public.activity_log ADD COLUMN IF NOT EXISTS screen_path VARCHAR(512)",
    )
    op.execute(
        "ALTER TABLE public.error_log ADD COLUMN IF NOT EXISTS screen_path VARCHAR(512)",
    )


def downgrade() -> None:
    op.execute("ALTER TABLE public.error_log DROP COLUMN IF EXISTS screen_path")
    op.execute("ALTER TABLE public.activity_log DROP COLUMN IF EXISTS screen_path")
