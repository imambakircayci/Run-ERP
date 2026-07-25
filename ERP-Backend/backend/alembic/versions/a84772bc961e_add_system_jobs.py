"""add system jobs

Revision ID: a84772bc961e
Revises: 20260725_01
Create Date: 2026-07-25 12:03:42.603824

IDEMPOTENT: entrypoint önce `create_all` çalıştırdığından (modelden jobtype/jobstatus
enum'ları + system_jobs tablosu yaratılmış olabilir) bu migration nesneleri tekrar
yaratmaya çalışırsa `DuplicateObjectError` ile açılış çöker (N6). Bu yüzden enum'lar
`checkfirst=True` ile, kolonlar `create_type=False` ile ve tablo `has_table` guard'ıyla
oluşturulur; nesne zaten varsa atlanır.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a84772bc961e'
down_revision: Union[str, None] = '20260725_01'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_JOBTYPE_VALUES = ('BACKUP_FULL', 'BACKUP_TENANT', 'RESTORE_FULL', 'RESTORE_TENANT')
_JOBSTATUS_VALUES = ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')


def upgrade() -> None:
    bind = op.get_bind()

    # Enum tipleri — zaten varsa (create_all) atla.
    postgresql.ENUM(*_JOBTYPE_VALUES, name='jobtype').create(bind, checkfirst=True)
    postgresql.ENUM(*_JOBSTATUS_VALUES, name='jobstatus').create(bind, checkfirst=True)

    # Tablo zaten varsa (create_all) atla.
    if not sa.inspect(bind).has_table('system_jobs', schema='public'):
        op.create_table(
            'system_jobs',
            sa.Column('id', sa.UUID(), nullable=False),
            sa.Column(
                'job_type',
                postgresql.ENUM(*_JOBTYPE_VALUES, name='jobtype', create_type=False),
                nullable=False,
            ),
            sa.Column('target_tenant_schema', sa.String(), nullable=True),
            sa.Column('target_snapshot_id', sa.String(), nullable=True),
            sa.Column(
                'status',
                postgresql.ENUM(*_JOBSTATUS_VALUES, name='jobstatus', create_type=False),
                nullable=False,
            ),
            sa.Column('logs', sa.Text(), nullable=True),
            sa.Column('created_by', sa.UUID(), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
            sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
            sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
            sa.ForeignKeyConstraint(['created_by'], ['public.platform_admins.id'], ),
            sa.PrimaryKeyConstraint('id'),
            schema='public',
        )
        op.create_index(
            op.f('ix_public_system_jobs_id'), 'system_jobs', ['id'], unique=False, schema='public',
        )


def downgrade() -> None:
    bind = op.get_bind()
    if sa.inspect(bind).has_table('system_jobs', schema='public'):
        op.drop_index(op.f('ix_public_system_jobs_id'), table_name='system_jobs', schema='public')
        op.drop_table('system_jobs', schema='public')
    postgresql.ENUM(name='jobstatus').drop(bind, checkfirst=True)
    postgresql.ENUM(name='jobtype').drop(bind, checkfirst=True)
