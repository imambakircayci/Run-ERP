"""platform_admins + admin_backup_codes + admin_audit_log (public) — C1 admin auth

Revision ID: 20260725_01
Revises: 20260527_06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260725_01"
down_revision: str | None = "20260527_06"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            CREATE TABLE IF NOT EXISTS public.platform_admins (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                email VARCHAR(255) NOT NULL UNIQUE,
                full_name VARCHAR(255),
                hashed_password VARCHAR(255) NOT NULL,
                role VARCHAR(20) NOT NULL DEFAULT 'read_only',
                is_active BOOLEAN NOT NULL DEFAULT true,
                totp_secret_enc VARCHAR(512),
                totp_enabled BOOLEAN NOT NULL DEFAULT false,
                failed_attempts INTEGER NOT NULL DEFAULT 0,
                locked_until TIMESTAMPTZ,
                last_login_at TIMESTAMPTZ,
                last_login_ip VARCHAR(64),
                password_reset_token_hash VARCHAR(128),
                password_reset_sent_at TIMESTAMPTZ,
                invited_by UUID,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """,
        ),
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_platform_admins_email "
            "ON public.platform_admins (email)",
        ),
    )

    op.execute(
        sa.text(
            """
            CREATE TABLE IF NOT EXISTS public.admin_backup_codes (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                admin_id UUID NOT NULL REFERENCES public.platform_admins(id) ON DELETE CASCADE,
                code_hash VARCHAR(255) NOT NULL,
                used_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """,
        ),
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_admin_backup_codes_admin_id "
            "ON public.admin_backup_codes (admin_id)",
        ),
    )

    op.execute(
        sa.text(
            """
            CREATE TABLE IF NOT EXISTS public.admin_audit_log (
                id BIGSERIAL PRIMARY KEY,
                occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                actor_id UUID,
                actor_email VARCHAR(255),
                actor_ip VARCHAR(64),
                action VARCHAR(64) NOT NULL,
                target_type VARCHAR(64),
                target_id VARCHAR(128),
                tenant_id UUID,
                detail JSONB
            )
            """,
        ),
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_admin_audit_log_occurred_at "
            "ON public.admin_audit_log (occurred_at)",
        ),
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_admin_audit_log_action "
            "ON public.admin_audit_log (action)",
        ),
    )


def downgrade() -> None:
    op.execute(sa.text("DROP TABLE IF EXISTS public.admin_audit_log CASCADE"))
    op.execute(sa.text("DROP TABLE IF EXISTS public.admin_backup_codes CASCADE"))
    op.execute(sa.text("DROP TABLE IF EXISTS public.platform_admins CASCADE"))
