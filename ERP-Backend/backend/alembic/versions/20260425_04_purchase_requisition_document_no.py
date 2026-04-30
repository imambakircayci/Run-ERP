"""purchase_requisition_headers.document_no (SAT-YYYY-NNNN)

Kolon var olan tenant şemalarında tenant_schema_sync_service ile de eklenir;
bu revizyon sadece alembic çizgisini tutar.

Revision ID: 20260425_04
Revises: 20260425_03
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20260425_04"
down_revision: str | None = "20260425_03"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # TenantBase tabloları çoğunlukla create_all + sync ile; public tarafı no-op.
    pass


def downgrade() -> None:
    pass
