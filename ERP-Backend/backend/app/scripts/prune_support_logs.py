"""Destek portalı kayıt temizliği — `activity_log`, `error_log` ve kapanmış oturumlar.

Denetim ve hata kayıtları her yazma isteğinde büyür. Saklama süresini aşan satırlar
**toplu (batch) DELETE** ile silinir; tek bir dev DELETE tabloyu kilitleyip üretimi
etkilemesin diye her turda sınırlı sayıda satır silinir ve ayrı commit'lenir.

Süreler `.env` ile yönetilir:
  ACTIVITY_AUDIT_RETENTION_DAYS (varsayılan 365)
  ERROR_LOG_RETENTION_DAYS      (varsayılan 180)

Kullanım (backend konteyneri içinde):
    docker compose exec backend python -m app.scripts.prune_support_logs [--dry-run]

Öneri: günde bir kez, düşük trafikli saatte cron ile çalıştırın.
Bkz. docs/destek-portali/destek-runbook.md
"""

from __future__ import annotations

import argparse
import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.config import get_settings
from app.db.session import engine

_settings = get_settings()

#: Tek turda silinecek azami satır — uzun kilit ve şişkin WAL oluşmasın.
BATCH_SIZE = 5_000
#: Güvenlik freni: tek çalıştırmada silinebilecek azami tur sayısı.
MAX_BATCHES = 2_000

#: Kapanmış destek oturumları denetim kaydıdır; aktivite kayıtlarıyla aynı süre saklanır.
_TABLES = (
    ("public.activity_log", "occurred_at", "ACTIVITY_AUDIT_RETENTION_DAYS"),
    ("public.error_log", "occurred_at", "ERROR_LOG_RETENTION_DAYS"),
    ("public.support_sessions", "started_at", "ACTIVITY_AUDIT_RETENTION_DAYS"),
)


async def _count_older_than(
    connection: AsyncConnection, table: str, column: str, cutoff: datetime,
) -> int:
    result = await connection.execute(
        text(f"SELECT count(*) FROM {table} WHERE {column} < :cutoff"),  # noqa: S608 — sabit tablo listesi
        {"cutoff": cutoff},
    )
    return int(result.scalar_one())


async def _delete_older_than(
    connection: AsyncConnection, table: str, column: str, cutoff: datetime,
) -> int:
    """Toplu DELETE — silinen toplam satır sayısını döndürür."""
    deleted_total = 0
    for _ in range(MAX_BATCHES):
        result = await connection.execute(
            text(  # noqa: S608 — tablo/kolon adları sabit listeden gelir, kullanıcı girdisi değil
                f"DELETE FROM {table} WHERE ctid IN ("
                f"  SELECT ctid FROM {table} WHERE {column} < :cutoff LIMIT :batch"
                f")",
            ),
            {"cutoff": cutoff, "batch": BATCH_SIZE},
        )
        deleted = result.rowcount or 0
        deleted_total += deleted
        if deleted < BATCH_SIZE:
            break
    return deleted_total


async def prune(dry_run: bool = False) -> dict[str, int]:
    now = datetime.now(timezone.utc)
    summary: dict[str, int] = {}

    async with engine.begin() as connection:
        for table, column, setting_name in _TABLES:
            days = int(getattr(_settings, setting_name))
            cutoff = now - timedelta(days=days)

            if dry_run:
                count = await _count_older_than(connection, table, column, cutoff)
                print(f"[dry-run] {table}: {count} satır {days} günden eski ({cutoff:%Y-%m-%d})")
                summary[table] = count
                continue

            deleted = await _delete_older_than(connection, table, column, cutoff)
            print(f"{table}: {deleted} satır silindi (> {days} gün)")
            summary[table] = deleted

    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Destek portalı kayıtlarını temizler.")
    parser.add_argument(
        "--dry-run", action="store_true", help="Silmeden yalnız kaç satır etkileneceğini gösterir.",
    )
    args = parser.parse_args()

    asyncio.run(prune(dry_run=args.dry_run))


if __name__ == "__main__":
    main()
