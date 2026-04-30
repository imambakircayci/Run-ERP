"""purchase_receipt_headers.purchase_invoice_document_no (SAF- serisi)

Kolon var olan tenant şemalarında tenant_schema_sync_service ile de eklenir;
bu revizyon sadece alembic çizgisini tutar.

Revision ID: 20260425_06
Revises: 20260425_05
"""

from collections.abc import Sequence

revision: str = "20260425_06"
down_revision: str | None = "20260425_05"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
