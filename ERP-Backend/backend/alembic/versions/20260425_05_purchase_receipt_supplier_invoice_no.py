"""purchase_receipt_headers.supplier_purchase_invoice_no (satınalma f. listesi)

Kolon var olan tenant şemalarında tenant_schema_sync_service ile de eklenir;
bu revizyon sadece alembic çizgisini tutar.

Revision ID: 20260425_05
Revises: 20260425_04
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20260425_05"
down_revision: str | None = "20260425_04"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
