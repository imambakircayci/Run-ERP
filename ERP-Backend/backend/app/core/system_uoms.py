"""Tenant başına otomatik gelen, değiştirilemeyen sistem ölçü birimleri."""

from typing import NamedTuple

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.constants import SCHEMA_NAME_PATTERN


class SystemUomRow(NamedTuple):
    code: str
    name: str
    international_code: str | None


# Kodlar büyük harf; API oluşturmada aynı set rezerve edilir.
SYSTEM_UNITS_OF_MEASURE: tuple[SystemUomRow, ...] = (
    SystemUomRow("ADET", "Adet", "NIU"),
    SystemUomRow("KG", "Kilogram", "KGM"),
    SystemUomRow("G", "Gram", "GRM"),
    SystemUomRow("M", "Metre", "MTR"),
    SystemUomRow("M2", "Metrekare", "MTK"),
    SystemUomRow("M3", "Metreküp", "MTQ"),
    SystemUomRow("LT", "Litre", "LTR"),
    SystemUomRow("PK", "Paket", None),
    SystemUomRow("KOLI", "Koli", None),
)

SYSTEM_UOM_CODES: frozenset[str] = frozenset(r.code for r in SYSTEM_UNITS_OF_MEASURE)


async def ensure_system_units_of_measure(connection: AsyncConnection, schema_name: str) -> None:
    """Şemada is_system kolonunu garanti eder, eksik sistem birimlerini ekler, kod eşleşen satırları kilitler."""
    if not SCHEMA_NAME_PATTERN.match(schema_name):
        raise ValueError(f"Geçersiz şema adı: {schema_name}")

    await connection.execute(
        text(
            f'ALTER TABLE "{schema_name}".units_of_measure '
            "ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT false",
        ),
    )

    for row in SYSTEM_UNITS_OF_MEASURE:
        # Aynı :code iki kez kullanılırsa asyncpg'de tip çıkarımı çakışabiliyor; ayrı isimler kullan.
        await connection.execute(
            text(
                f'INSERT INTO "{schema_name}".units_of_measure '
                "(id, code, name, international_code, is_active, is_system) "
                "SELECT gen_random_uuid(), :code_ins, :name, :iso, true, true "
                f'WHERE NOT EXISTS (SELECT 1 FROM "{schema_name}".units_of_measure u WHERE u.code = :code_chk)',
            ),
            {
                "code_ins": row.code,
                "code_chk": row.code,
                "name": row.name,
                "iso": row.international_code,
            },
        )

    for row in SYSTEM_UNITS_OF_MEASURE:
        await connection.execute(
            text(
                f'UPDATE "{schema_name}".units_of_measure '
                "SET is_system = true, is_active = true "
                "WHERE code = :code",
            ),
            {"code": row.code},
        )
