"""drop license and permission package tables

Revision ID: 20260418_01
Revises: 20260414_01
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20260418_01"
down_revision: str | None = "20260414_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.license_activation_requests CASCADE")
    op.execute("DROP TABLE IF EXISTS public.registration_package_selections CASCADE")
    op.execute("DROP TABLE IF EXISTS public.tenant_licenses CASCADE")
    op.execute("DROP TABLE IF EXISTS public.permission_package_items CASCADE")
    op.execute("DROP TABLE IF EXISTS public.permission_packages CASCADE")
    op.execute("ALTER TABLE public.tenants DROP COLUMN IF EXISTS license_package_name")
    op.execute("ALTER TABLE public.tenants DROP COLUMN IF EXISTS license_start_at")
    op.execute("ALTER TABLE public.tenants DROP COLUMN IF EXISTS license_end_at")


def downgrade() -> None:
    """Yeniden oluşturma yok; lisans modülü kaldırıldı."""
    pass
