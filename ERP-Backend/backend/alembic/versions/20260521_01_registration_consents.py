"""registration_consents — KVKK/sözleşme onay kayıtları (public).

Revision ID: 20260521_01
Revises: 20260520_02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260521_01"
down_revision: str | None = "20260520_02"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            CREATE TABLE IF NOT EXISTS public.registration_consents (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
                contact_email VARCHAR(255) NOT NULL,
                consent_type VARCHAR(32) NOT NULL,
                granted BOOLEAN NOT NULL,
                document_version VARCHAR(32) NOT NULL,
                ip_address VARCHAR(64),
                user_agent TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """,
        ),
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_registration_consents_email "
            "ON public.registration_consents(contact_email)",
        ),
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_registration_consents_tenant "
            "ON public.registration_consents(tenant_id)",
        ),
    )


def downgrade() -> None:
    op.execute(sa.text("DROP TABLE IF EXISTS public.registration_consents"))
