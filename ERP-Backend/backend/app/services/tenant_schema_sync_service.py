from collections.abc import Sequence

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.constants import SCHEMA_NAME_PATTERN
from app.core.system_uoms import ensure_system_units_of_measure
from app.core.withholding_codes import WITHHOLDING_CODE_CATALOG
from app.db.base import TenantBase


class TenantSchemaSyncService:
    """Var olan tenant şemalarındaki zorunlu kolonları güncel tutar."""

    @staticmethod
    async def sync_existing_schemas(connection: AsyncConnection) -> None:
        await connection.execute(
            text(
                "ALTER TABLE public.tenants "
                "ADD COLUMN IF NOT EXISTS seat_limit INTEGER NOT NULL DEFAULT 999"
            ),
        )

        result = await connection.execute(
            text("SELECT schema_name FROM public.tenants"),
        )
        schema_names: Sequence[str] = result.scalars().all()

        for schema_name in schema_names:
            if not SCHEMA_NAME_PATTERN.match(schema_name):
                continue

            # Yeni TenantBase tablolarını (malzeme, birim vb.) eksikse oluştur.
            await connection.execute(
                text(f'SET search_path TO "{schema_name}", public'),
            )
            await connection.run_sync(
                lambda sync_conn: TenantBase.metadata.create_all(sync_conn, checkfirst=True),
            )
            await ensure_system_units_of_measure(connection, schema_name)
            await connection.execute(text("SET search_path TO public"))

            # Multi-tenant kullanıcı tablosunda permission alanını eski şemalara da ekle.
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '[]'::jsonb"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_verification_token VARCHAR(64)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_verification_sent_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_change_new_email VARCHAR(255)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_change_new_token VARCHAR(64)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS email_change_new_sent_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS password_reset_token VARCHAR(64)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".users '
                    "ADD COLUMN IF NOT EXISTS password_reset_sent_at TIMESTAMPTZ"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".partners '
                    "ADD COLUMN IF NOT EXISTS is_personnel BOOLEAN NOT NULL DEFAULT false"
                ),
            )

            # material_master'a alış/satış KDV sütunları
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS purchase_vat_rate NUMERIC(5,2)"
                ),
            )
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS sales_vat_rate NUMERIC(5,2)"
                ),
            )

            # material_master'a bundle_type sütunu (DYNAMIC / STATIC / NULL)
            await connection.execute(
                text(
                    f'ALTER TABLE "{schema_name}".material_master '
                    "ADD COLUMN IF NOT EXISTS bundle_type VARCHAR(20)"
                ),
            )

            # Tevkifat kodu ayarları seed
            await _seed_withholding_codes(connection, schema_name)

            # Varsayılan şube (mizan kırılımı)
            await connection.execute(
                text(
                    f'INSERT INTO "{schema_name}".branches (id, code, name, is_active) '
                    "SELECT gen_random_uuid(), 'MAIN', 'Merkez', true "
                    f'WHERE NOT EXISTS (SELECT 1 FROM "{schema_name}".branches LIMIT 1)',
                ),
            )


async def _seed_withholding_codes(connection: AsyncConnection, schema_name: str) -> None:
    """withholding_code_settings tablosu boşsa 25 kodu is_enabled=true olarak ekler."""
    result = await connection.execute(
        text(f'SELECT COUNT(*) FROM "{schema_name}".withholding_code_settings'),
    )
    count = result.scalar_one()
    if count and count > 0:
        return
    for cat in WITHHOLDING_CODE_CATALOG:
        await connection.execute(
            text(
                f'INSERT INTO "{schema_name}".withholding_code_settings (code, is_enabled) '
                "VALUES (:code, true) ON CONFLICT (code) DO NOTHING"
            ),
            {"code": cat.code},
        )
