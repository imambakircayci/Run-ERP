"""Destek portalı: activity_log + error_log + support_sessions (Aşama 1-2-4)

Revision ID: 20260728_01
Revises: 20260725_04
Create Date: 2026-07-28

IDEMPOTENT: entrypoint önce `Base.metadata.create_all` çalıştırdığından tablo ve
indeksler zaten yaratılmış olabilir; bu migration `has_table` / `IF NOT EXISTS`
guard'larıyla nesne varsa atlar (bkz. a84772bc961e'deki N6 notu).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260728_01"
down_revision: str | None = "20260725_04"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()

    if not sa.inspect(bind).has_table("activity_log", schema="public"):
        op.create_table(
            "activity_log",
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column(
                "occurred_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column("request_id", sa.String(length=32), nullable=True),
            sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("actor_email", sa.String(length=255), nullable=True),
            sa.Column(
                "actor_type",
                sa.String(length=16),
                server_default=sa.text("'user'"),
                nullable=False,
            ),
            sa.Column("impersonator_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("impersonator_email", sa.String(length=255), nullable=True),
            sa.Column("support_session_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("method", sa.String(length=10), nullable=False),
            sa.Column("path", sa.String(length=512), nullable=False),
            sa.Column("route_template", sa.String(length=512), nullable=True),
            sa.Column("status_code", sa.Integer(), nullable=False),
            sa.Column("duration_ms", sa.Integer(), nullable=True),
            sa.Column("ip", sa.String(length=64), nullable=True),
            sa.Column("user_agent", sa.String(length=512), nullable=True),
            sa.Column("entity_type", sa.String(length=64), nullable=True),
            sa.Column("entity_id", sa.String(length=128), nullable=True),
            sa.Column("request_body", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
            sa.Column("error_code", sa.String(length=64), nullable=True),
            sa.Column("error_message", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
            schema="public",
        )

    # İndeksler ayrı ayrı ve IF NOT EXISTS ile: create_all tabloyu yaratmışsa
    # indeksleri de yaratmıştır, ama kısmi indeks adları elle yönetiliyor.
    statements = (
        "CREATE INDEX IF NOT EXISTS ix_public_activity_log_occurred_at "
        "ON public.activity_log (occurred_at)",
        "CREATE INDEX IF NOT EXISTS ix_activity_log_tenant_time "
        "ON public.activity_log (tenant_id, occurred_at)",
        "CREATE INDEX IF NOT EXISTS ix_activity_log_request_id "
        "ON public.activity_log (request_id)",
        "CREATE INDEX IF NOT EXISTS ix_activity_log_actor_time "
        "ON public.activity_log (actor_user_id, occurred_at)",
        "CREATE INDEX IF NOT EXISTS ix_activity_log_support_session "
        "ON public.activity_log (support_session_id)",
        "CREATE INDEX IF NOT EXISTS ix_activity_log_failures "
        "ON public.activity_log (occurred_at) WHERE status_code >= 400",
    )
    for statement in statements:
        op.execute(statement)

    # ── error_log (Aşama 2) ────────────────────────────────────────────────
    if not sa.inspect(bind).has_table("error_log", schema="public"):
        op.create_table(
            "error_log",
            sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
            sa.Column(
                "occurred_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column("request_id", sa.String(length=32), nullable=True),
            sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
            sa.Column("user_email", sa.String(length=255), nullable=True),
            sa.Column(
                "source",
                sa.String(length=16),
                server_default=sa.text("'backend'"),
                nullable=False,
            ),
            sa.Column(
                "level", sa.String(length=16), server_default=sa.text("'error'"), nullable=False,
            ),
            sa.Column("http_status", sa.Integer(), nullable=True),
            sa.Column("error_code", sa.String(length=64), nullable=True),
            sa.Column("exc_type", sa.String(length=128), nullable=True),
            sa.Column("message", sa.Text(), nullable=False),
            sa.Column("stack_trace", sa.Text(), nullable=True),
            sa.Column("method", sa.String(length=10), nullable=True),
            sa.Column("path", sa.String(length=512), nullable=True),
            sa.Column("request_body", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
            sa.Column("user_agent", sa.String(length=512), nullable=True),
            sa.Column("fingerprint", sa.String(length=64), nullable=True),
            sa.Column("sentry_event_id", sa.String(length=64), nullable=True),
            sa.PrimaryKeyConstraint("id"),
            schema="public",
        )

    error_indexes = (
        "CREATE INDEX IF NOT EXISTS ix_public_error_log_occurred_at "
        "ON public.error_log (occurred_at)",
        "CREATE INDEX IF NOT EXISTS ix_error_log_tenant_time "
        "ON public.error_log (tenant_id, occurred_at)",
        "CREATE INDEX IF NOT EXISTS ix_error_log_fingerprint_time "
        "ON public.error_log (fingerprint, occurred_at)",
        "CREATE INDEX IF NOT EXISTS ix_error_log_request_id ON public.error_log (request_id)",
    )
    for statement in error_indexes:
        op.execute(statement)

    # ── support_sessions (Aşama 4) ─────────────────────────────────────────
    if not sa.inspect(bind).has_table("support_sessions", schema="public"):
        op.create_table(
            "support_sessions",
            sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
            sa.Column("admin_id", postgresql.UUID(as_uuid=True), nullable=False),
            sa.Column("admin_email", sa.String(length=255), nullable=False),
            sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
            sa.Column("target_user_id", postgresql.UUID(as_uuid=True), nullable=False),
            sa.Column("target_email", sa.String(length=255), nullable=False),
            sa.Column("reason", sa.Text(), nullable=False),
            sa.Column(
                "started_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("now()"),
                nullable=False,
            ),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("end_reason", sa.String(length=16), nullable=True),
            sa.Column("ip", sa.String(length=64), nullable=True),
            sa.Column("access_jti", sa.String(length=64), nullable=True),
            sa.Column(
                "write_count", sa.Integer(), server_default=sa.text("0"), nullable=False,
            ),
            sa.PrimaryKeyConstraint("id"),
            schema="public",
        )

    support_indexes = (
        "CREATE INDEX IF NOT EXISTS ix_support_sessions_tenant_time "
        "ON public.support_sessions (tenant_id, started_at)",
        "CREATE INDEX IF NOT EXISTS ix_support_sessions_admin_time "
        "ON public.support_sessions (admin_id, started_at)",
    )
    for statement in support_indexes:
        op.execute(statement)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("support_sessions", schema="public"):
        op.drop_table("support_sessions", schema="public")
    if inspector.has_table("error_log", schema="public"):
        op.drop_table("error_log", schema="public")
    if inspector.has_table("activity_log", schema="public"):
        op.drop_table("activity_log", schema="public")
