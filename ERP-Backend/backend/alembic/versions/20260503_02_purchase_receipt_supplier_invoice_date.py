"""Mal kabul header'a tedarikçi fatura tarihi (supplier_invoice_date) kolonu.

Fatura listesi "Belge tarihi" sütunu, fatura formunda kullanıcının girdiği
tarihi göstersin diye `purchase_receipt_headers.supplier_invoice_date`
eklenir. Tedarikçi alış faturası kaydı oluşturulduğunda doldurulur;
listelerde fallback `receipt_date` üzerinden yapılır.

Revision ID: 20260503_02
Revises: 20260503_01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260503_02"
down_revision: str | None = "20260503_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".purchase_receipt_headers
                ADD COLUMN IF NOT EXISTS supplier_invoice_date DATE
                '''
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        op.execute(
            sa.text(
                f'''
                ALTER TABLE "{s}".purchase_receipt_headers
                DROP COLUMN IF EXISTS supplier_invoice_date
                '''
            )
        )
