"""fi_documents / fi_universal_journal_lines tabloları kaldırıldı.

Kullanılmayan muhasebe-fişleme alt sistemi (fi_documents + accounting/postings
API'leri ve servisleri) tamamen kaldırıldığı için ilgili tablolar düşürülür.
Fiş (voucher_entry) akışı bu tablolardan zaten bağımsızdır.

Revision ID: 20260519_04
Revises: 20260519_03
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20260519_04"
down_revision: str | None = "20260519_03"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT schema_name FROM public.tenants")).fetchall()
    for (schema_name,) in rows:
        if not schema_name:
            continue
        s = schema_name
        # Önce satır tablosu (fi_documents'e FK), sonra başlık. CASCADE ek bağları temizler.
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".fi_universal_journal_lines CASCADE'))
        op.execute(sa.text(f'DROP TABLE IF EXISTS "{s}".fi_documents CASCADE'))


def downgrade() -> None:
    # Bu alt sistem koddan tamamen kaldırıldığı için tablolar model metadata'sından
    # yeniden üretilemez; geri alma desteklenmez.
    pass
